"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { cloudStore, localStore, supabase, type Store } from "../lib/store.ts";
import type { Data, Trade } from "../lib/types.ts";
import Calendar from "./Calendar.tsx";
import Home from "./Home.tsx";
import Login from "./Login.tsx";
import Settings from "./Settings.tsx";
import TradeForm from "./TradeForm.tsx";

const tabs = [
  ["home", "ホーム", "M3 11l9-7 9 7v9H3zM10 20v-6h4v6"],
  ["calendar", "カレンダー", "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"],
  ["setup", "設定", "M4 7h16M4 12h16M4 17h16M9 5v4M15 10v4M8 15v4"],
] as const;

export interface Ctx {
  data: Data;
  store: Store;
  /** 保存してから読み直す。失敗したら例外を投げる */
  save: (f: () => Promise<unknown>, done?: string) => Promise<void>;
  openTrade: (t: Trade | { day?: string }) => void;
}
export const message = (e: unknown) => (e instanceof Error && e.message ? e.message : "うまくいきませんでした。もう一度試してください");

export default function App() {
  // undefined=確認中、null=ログインしていない
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [tab, setTab] = useState("home");
  const [editing, setEditing] = useState<Trade | { day?: string } | null>(null);

  useEffect(() => {
    const go = () => setTab(tabs.find(([id]) => `#${id}` === location.hash)?.[0] ?? "home");
    go();
    const change = () => { go(); scrollTo(0, 0); };
    addEventListener("hashchange", change);
    return () => removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    if (!supabase) return setUserId("local");
    const { data: s } = supabase.auth.onAuthStateChange((_, session) => setUserId(session?.user.id ?? null));
    return () => s.subscription.unsubscribe();
  }, []);

  const store = useMemo(() => (!userId ? null : supabase ? cloudStore(supabase, userId) : localStore()), [userId]);
  const load = useCallback(async () => {
    if (!store) return setData(null);
    try { setData(await store.load()); setError(""); } catch (e) { setError(message(e)); }
  }, [store]);
  useEffect(() => { load(); }, [load]);
  // 別の端末で記録したあと、この画面に戻ったら読み直す
  useEffect(() => {
    const f = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, [load]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const save: Ctx["save"] = async (f, done = "保存しました") => { await f(); await load(); setToast(done); };

  if (userId === null) return <Login />;
  if (!data || !store)
    return <div className="login" role="status">{error ? <><p className="err">{error}</p><button className="btn" onClick={load}>もう一度読み込む</button></> : <p className="m">読み込んでいます</p>}</div>;

  const ctx: Ctx = { data, store, save, openTrade: setEditing };
  return (
    <div className="app">
      <header className="top"><h1>ゴールド手帳</h1><button className="btn main-btn" onClick={() => setEditing({})}>取引を記録</button></header>
      <nav className="nav" aria-label="画面">
        {tabs.map(([id, name, d]) => <a key={id} href={`#${id}`} aria-current={tab === id ? "page" : undefined}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>{name}</a>)}
      </nav>
      <main className={`main ${tab === "home" ? "home" : ""}`}>
        {error && <p className="err full" role="alert">最新の記録を読み込めませんでした：{error}</p>}
        {store.mode === "local" && <p className="notice full">お試しモード：記録はこのブラウザにだけ保存されます。大事な記録は設定からバックアップしてください。</p>}
        {tab === "home" && <Home {...ctx} />}
        {tab === "calendar" && <Calendar {...ctx} />}
        {tab === "setup" && <Settings key={JSON.stringify(data.settings)} {...ctx} />}
      </main>
      {editing && <TradeForm {...ctx} target={editing} onClose={() => setEditing(null)} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
