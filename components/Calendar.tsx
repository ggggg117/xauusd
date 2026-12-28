"use client";
import { useEffect, useMemo, useState } from "react";
import { addDays, byDay, dayOf, exitPnl, sumDays, tradePnl } from "../lib/calc.ts";
import { jaDay, money, price, tone } from "../lib/format.ts";
import { message, type Ctx } from "./App.tsx";

const Note = ({ day, body, store, save }: { day: string; body: string } & Pick<Ctx, "store" | "save">) => {
  const [v, setV] = useState(body);
  const [error, setError] = useState("");
  useEffect(() => { setV(body); setError(""); }, [day, body]);
  return (
    <div style={{ display: "grid", gap: 8, marginTop: 14 }}>
      <label>この日のメモ<textarea value={v} onChange={(e) => setV(e.target.value)} /></label>
      {error && <p className="err" role="alert">{error}</p>}
      {v !== body && <button className="btn" onClick={() => save(() => store.saveNote(day, v.trim())).catch((e) => setError(message(e)))}>メモを保存</button>}
    </div>
  );
};

export default function Calendar({ data, store, save, openTrade }: Ctx) {
  const s = data.settings, c = s.account_currency, today = dayOf(new Date(), s.day_boundary);
  const [day, setDay] = useState(today);
  const [ym, setYm] = useState(today.slice(0, 7));
  const days = useMemo(() => byDay(data.trades, s), [data, s]);
  const month = sumDays(days, ym), year = sumDays(days, ym.slice(0, 4));
  const max = Math.max(1e-9, ...Object.entries(days).filter(([k]) => k.startsWith(ym)).map(([, v]) => Math.abs(v.pnl)));

  // 月曜始まり。月の最初の日を含む週から並べる
  const first = `${ym}-01`, back = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const weeks: string[][] = [];
  for (let d = addDays(first, -back); d.slice(0, 7) <= ym; d = addDays(d, 7)) weeks.push(Array.from({ length: 7 }, (_, i) => addDays(d, i)));

  const move = (n: number) => {
    const [y, m] = ym.split("-").map(Number);
    const next = new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
    setYm(next);
    setDay(next === today.slice(0, 7) ? today : `${next}-01`);
  };
  const cell = (n: number) => `${n > 0 ? "+" : n < 0 ? "-" : ""}${Math.abs(n).toLocaleString("ja-JP", { maximumFractionDigits: c === "JPY" ? 0 : 1, useGrouping: false })}`;
  const sel = days[day], list = data.trades.filter((t) => sel?.tradeIds.includes(t.id) || dayOf(t.entry_at, s.day_boundary) === day)
    .sort((a, b) => a.entry_at.localeCompare(b.entry_at) || a.created_at.localeCompare(b.created_at));

  return (
    <>
      <div className="row" style={{ alignItems: "center" }}>
        <div className="monthnav">
          <button className="btn" onClick={() => move(-1)} aria-label="前の月">‹</button>
          <h2 className="num">{Number(ym.slice(0, 4))}年{Number(ym.slice(5))}月</h2>
          <button className="btn" onClick={() => move(1)} aria-label="次の月">›</button>
          {ym !== today.slice(0, 7) && <button className="link" onClick={() => { setYm(today.slice(0, 7)); setDay(today); }}>今月へ</button>}
        </div>
        <p className="num"><b className={tone(month)} style={{ fontSize: 20 }}>{money(month, c, true)}</b>　<span className="m">{ym.slice(0, 4)}年 {money(year, c, true)}</span></p>
      </div>
      {s.monthly_goal && <div><p className="m num">月間目標 {money(s.monthly_goal, c)}の{Math.max(0, Math.floor((month / s.monthly_goal) * 100))}%</p><div className="bar"><i style={{ width: `${Math.min(100, Math.max(0, (month / s.monthly_goal) * 100))}%` }} /></div></div>}
      <div className="cal">
        <div className="wk">{[..."月火水木金土日"].map((w) => <span key={w}>{w}</span>)}</div>
        {weeks.map((w) => {
          const sum = w.reduce((a, d) => a + (days[d]?.pnl ?? 0), 0), any = w.some((d) => days[d]);
          return (
            <div className="wk" key={w[0]}>
              {w.map((d) => {
                const x = days[d];
                const label = `${jaDay(d)}${x ? ` ${money(x.pnl, c, true)}、${x.tradeIds.length}回` : " 決済なし"}`;
                return (
                  <button key={d} className={`day ${d.startsWith(ym) ? "" : "out"} ${d === today ? "today" : ""}`} aria-label={label} aria-pressed={d === day} onClick={() => setDay(d)}
                    style={x && { background: `color-mix(in srgb, var(--${x.pnl < 0 ? "dn" : x.pnl > 0 ? "up" : "m"}) ${Math.round(10 + (28 * Math.abs(x.pnl)) / max)}%, var(--p2))` }}>
                    {Number(d.slice(8))}{x && <><b className="num">{cell(x.pnl)}</b><small>{x.tradeIds.length}回</small></>}
                  </button>
                );
              })}
              <span className="wt num">{any && <>週 <b className={tone(sum)}>{money(sum, c, true)}</b></>}</span>
            </div>
          );
        })}
      </div>
      <section className="card">
        <div className="row"><h2>{jaDay(day)}</h2>{sel && <b className={`num ${tone(sel.pnl)}`}>{money(sel.pnl, c, true)}</b>}</div>
        {list.length === 0 && <p className="m" style={{ marginTop: 6 }}>この日の取引はありません</p>}
        {list.map((t) => {
          const here = t.exits.filter((e) => dayOf(e.exit_at, s.day_boundary) === day), p = here.reduce((a, e) => a + (exitPnl(t, e, s) ?? 0), 0);
          return (
            <button className="trade" key={t.id} onClick={() => openTrade(t)}>
              <span className="row"><b>{t.side === 1 ? "買い" : "売り"} <span className="num">{t.lots}ロット</span></b>{here.length ? <b className={`num ${tone(p)}`}>{money(p, c, true)}</b> : <span className="m">{t.exits.length ? `別の日に決済（${money(tradePnl(t, s), c, true)}）` : "保有中"}</span>}</span>
              <span className="m num">{price(t.entry_price)}{here.map((e) => ` → ${price(e.exit_price)}`).join("、")}</span><br />
              {[...t.reason_tags, ...t.emotion_tags, ...(t.followed_rules === false ? ["ルールを破った"] : [])].map((x) => <span className="tag" key={x}>{x}</span>)}
            </button>
          );
        })}
        <button className="btn" style={{ marginTop: 10 }} onClick={() => openTrade({ day })}>この日に取引を追加</button>
        <Note day={day} body={data.dayNotes[day] ?? ""} store={store} save={save} />
      </section>
    </>
  );
}
