import type { Data } from "./types.ts";
import type { Store } from "./store.ts";

interface Backup { app: "xauusd"; version: 1; savedAt: string; data: Data; images: Record<string, string> }

const toDataUrl = (b: Blob) =>
  new Promise<string>((ok, ng) => {
    const r = new FileReader();
    r.onload = () => ok(r.result as string);
    r.onerror = () => ng(r.error);
    r.readAsDataURL(b);
  });

export const makeBackup = async (store: Store): Promise<Backup> => {
  const data = await store.load();
  const images: Backup["images"] = {};
  for (const i of data.trades.flatMap((t) => t.images)) images[i.id] = await toDataUrl(await store.getImage(i.storage_path));
  return { app: "xauusd", version: 1, savedAt: new Date().toISOString(), data, images };
};

export const parseBackup = (text: string): Backup => {
  let b: Backup;
  try { b = JSON.parse(text); } catch { throw new Error("バックアップのファイルとして読めませんでした"); }
  if (b?.app !== "xauusd" || b.version !== 1 || !b.data?.settings || !Array.isArray(b.data.trades) || !Array.isArray(b.data.cashFlows))
    throw new Error("このアプリのバックアップではないようです");
  return b;
};

/** 同じ記録は上書きし、今ある他の記録は残す */
export const restoreBackup = async (store: Store, b: Backup) => {
  const now = (await store.load()).trades;
  const have = new Set(now.flatMap((t) => t.images.map((i) => i.id)));
  await store.saveSettings(b.data.settings);
  for (const t of b.data.trades) {
    await store.saveTrade({ ...t, images: now.find((x) => x.id === t.id)?.images ?? [] });
    for (const i of t.images)
      if (!have.has(i.id) && b.images[i.id]) await store.addImage(t.id, await (await fetch(b.images[i.id])).blob(), i.id);
  }
  for (const c of b.data.cashFlows) await store.saveCash(c);
  for (const [day, body] of Object.entries(b.data.dayNotes ?? {})) await store.saveNote(day, body);
};
