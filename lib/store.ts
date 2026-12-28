import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { defaultSettings, type CashFlow, type Data, type Settings, type Trade, type TradeImage } from "./types.ts";

export interface Store {
  mode: "cloud" | "local";
  load(): Promise<Data>;
  saveSettings(s: Settings): Promise<void>;
  saveTrade(t: Trade): Promise<void>;
  deleteTrade(t: Trade): Promise<void>;
  saveCash(c: CashFlow): Promise<void>;
  deleteCash(id: string): Promise<void>;
  saveNote(day: string, body: string): Promise<void>;
  addImage(tradeId: string, file: Blob, id: string): Promise<TradeImage>;
  getImage(path: string): Promise<Blob>;
  deleteImage(i: TradeImage): Promise<void>;
}

// ── お試しモード：このブラウザのIndexedDBに保存 ─────────
const openDb = () =>
  new Promise<IDBDatabase>((ok, ng) => {
    const r = indexedDB.open("xauusd", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ng(r.error);
  });

const emptyData = (): Data => ({ settings: defaultSettings, trades: [], cashFlows: [], dayNotes: {} });

export const localStore = (): Store => {
  const db = openDb();
  // 1回の処理で読んで書くので、2つのタブで開いていても片方の記録が消えない
  const kv = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore, done: (v: T) => void) => void) => {
    const tx = (await db).transaction("kv", mode);
    return new Promise<T>((ok, ng) => {
      let v: T;
      f(tx.objectStore("kv"), (x) => (v = x));
      tx.oncomplete = () => ok(v);
      tx.onabort = tx.onerror = () => ng(tx.error ?? new Error("このブラウザに保存できませんでした"));
    });
  };
  const change = (f: (d: Data) => void) =>
    kv<void>("readwrite", (s) => {
      const r = s.get("data");
      r.onsuccess = () => {
        const d: Data = r.result ?? emptyData();
        f(d);
        s.put(d, "data");
      };
    });
  const upsert = <T extends { id: string }>(a: T[], x: T) => {
    const i = a.findIndex((y) => y.id === x.id);
    if (i < 0) a.push(x); else a[i] = x;
  };
  return {
    mode: "local",
    load: () => kv<Data>("readonly", (s, done) => { const r = s.get("data"); r.onsuccess = () => done(r.result ?? emptyData()); }),
    saveSettings: (x) => change((d) => { d.settings = x; }),
    saveTrade: (t) => change((d) => upsert(d.trades, t)),
    deleteTrade: async (t) => {
      await kv<void>("readwrite", (s) => t.images.forEach((i) => s.delete(`img:${i.storage_path}`)));
      await change((d) => { d.trades = d.trades.filter((x) => x.id !== t.id); });
    },
    saveCash: (c) => change((d) => upsert(d.cashFlows, c)),
    deleteCash: (id) => change((d) => { d.cashFlows = d.cashFlows.filter((x) => x.id !== id); }),
    saveNote: (day, body) => change((d) => { if (body) d.dayNotes[day] = body; else delete d.dayNotes[day]; }),
    addImage: async (tradeId, file, id) => {
      const image = { id, storage_path: `${tradeId}/${id}.jpg` };
      await kv<void>("readwrite", (s) => { s.put(file, `img:${image.storage_path}`); });
      await change((d) => { const t = d.trades.find((x) => x.id === tradeId); if (t) upsert(t.images, image); });
      return image;
    },
    getImage: async (path) => {
      const b = await kv<Blob | undefined>("readonly", (s, done) => { const r = s.get(`img:${path}`); r.onsuccess = () => done(r.result); });
      if (!b) throw new Error("画像が見つかりません");
      return b;
    },
    deleteImage: async (i) => {
      await change((d) => d.trades.forEach((t) => { t.images = t.images.filter((x) => x.id !== i.id); }));
      await kv<void>("readwrite", (s) => { s.delete(`img:${i.storage_path}`); });
    },
  };
};

// ── Supabase：スマホとPCで同じ記録を見る ────────────────
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const supabase: SupabaseClient | null = url && key ? createClient(url, key) : null;

const iso = (v: string) => new Date(v).toISOString();
const PAGE = 500;

export const cloudStore = (sb: SupabaseClient, userId: string): Store => {
  const run = async <T>(q: PromiseLike<{ data: T; error: { message: string } | null }>) => {
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return data;
  };
  // Supabaseは一度に返す行数に上限があるので、最後まで分けて読む
  const all = async (table: string, select: string, order: string) => {
    const rows: any[] = [];
    for (;;) {
      const page = await run(sb.from(table).select(select).order(order).range(rows.length, rows.length + PAGE - 1));
      rows.push(...(page ?? []));
      if (!page || page.length < PAGE) return rows;
    }
  };
  const columns = Object.keys(defaultSettings);
  return {
    mode: "cloud",
    load: async () => {
      const [settings, trades, cash, notes] = await Promise.all([
        run(sb.from("settings").select(columns.join(",")).maybeSingle()),
        all("trades", "*, trade_exits(*), trade_images(id, storage_path)", "id"),
        all("cash_flows", "id, at, amount, note", "id"),
        all("day_notes", "day, body", "day"),
      ]);
      if (!settings) await run(sb.from("settings").insert({ ...defaultSettings, user_id: userId }));
      return {
        settings: (settings as unknown as Settings | null) ?? defaultSettings,
        trades: trades.map((t): Trade => ({
          id: t.id, created_at: iso(t.created_at), side: t.side, lots: t.lots, contract_size: t.contract_size, hold: t.hold,
          entry_at: iso(t.entry_at), entry_price: t.entry_price, stop_loss: t.stop_loss, take_profit: t.take_profit,
          reason_tags: t.reason_tags, emotion_tags: t.emotion_tags, followed_rules: t.followed_rules, reflection: t.reflection,
          exits: t.trade_exits.map((e: any) => ({
            id: e.id, exit_at: iso(e.exit_at), exit_price: e.exit_price, lots: e.lots,
            commission_usd: e.commission_usd, swap_usd: e.swap_usd, usdjpy: e.usdjpy, pnl_override: e.pnl_override,
          })),
          images: t.trade_images,
        })),
        cashFlows: cash.map((c) => ({ ...c, at: iso(c.at) })),
        dayNotes: Object.fromEntries(notes.map((n) => [n.day, n.body])),
      };
    },
    saveSettings: async (s) => { await run(sb.from("settings").upsert({ ...s, user_id: userId, updated_at: new Date().toISOString() })); },
    saveTrade: async ({ images: _, ...t }) => { await run(sb.rpc("save_trade", { t })); },
    deleteTrade: async (t) => {
      if (t.images.length) await run(sb.storage.from("charts").remove(t.images.map((i) => i.storage_path)));
      await run(sb.from("trades").delete().eq("id", t.id));
    },
    saveCash: async (c) => { await run(sb.from("cash_flows").upsert({ ...c, user_id: userId })); },
    deleteCash: async (id) => { await run(sb.from("cash_flows").delete().eq("id", id)); },
    saveNote: async (day, body) => {
      if (body) await run(sb.from("day_notes").upsert({ user_id: userId, day, body }));
      else await run(sb.from("day_notes").delete().eq("day", day));
    },
    addImage: async (tradeId, file, id) => {
      const image = { id, storage_path: `${userId}/${tradeId}/${id}.jpg` };
      await run(sb.storage.from("charts").upload(image.storage_path, file, { contentType: "image/jpeg" }));
      await run(sb.from("trade_images").insert({ ...image, trade_id: tradeId, user_id: userId }));
      return image;
    },
    getImage: async (path) => (await run(sb.storage.from("charts").download(path)))!,
    deleteImage: async (i) => {
      await run(sb.storage.from("charts").remove([i.storage_path]));
      await run(sb.from("trade_images").delete().eq("id", i.id));
    },
  };
};
