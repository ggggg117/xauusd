"use client";
import { balance, byDay, closedLots, isClosed, sumDays, todayStatus, toJstInput } from "../lib/calc.ts";
import { money, price, tone } from "../lib/format.ts";
import type { Ctx } from "./App.tsx";
import LotCalc from "./LotCalc.tsx";

export default function Home({ data, openTrade }: Ctx) {
  const s = data.settings, c = s.account_currency;
  const st = todayStatus(data), month = sumDays(byDay(data.trades, s), st.day.slice(0, 7));
  const open = data.trades.filter((t) => !isClosed(t)).sort((a, b) => b.entry_at.localeCompare(a.entry_at));
  return (
    <>
      {st.stop.length > 0 && <div className="stop full" role="alert"><b>今日は終了</b>{st.stop.join("。")}。続きは明日にしましょう。</div>}
      <section className="card"><h3>口座残高</h3><p className="big num">{money(balance(data), c)}</p>
        <div className="kv" style={{ marginTop: 14 }}>
          <div><h3>今日の損益</h3><b className={`num ${tone(st.pnl)}`}>{money(st.pnl, c, true)}</b></div>
          <div><h3>今月の損益</h3><b className={`num ${tone(month)}`}>{money(month, c, true)}</b></div>
          <div><h3>今日の損失上限まで</h3><b className="num">{money(st.room, c)}</b><span className="m num">上限 {money(st.limit, c)}</span></div>
          <div><h3>今日の取引</h3><b className="num">{st.entries}／{s.max_trades_per_day}回</b><span className="m">{st.streak > 0 ? `${st.streak}連敗中` : "連敗なし"}</span></div>
        </div>
      </section>
      <LotCalc data={data} />
      <section className="card full"><h3>保有中の取引</h3>
        {open.length === 0 ? <p className="m">保有中の取引はありません</p> : open.map((t) => (
          <button className="trade" key={t.id} onClick={() => openTrade(t)}>
            <span className="row"><b>{t.side === 1 ? "買い" : "売り"} <span className="num">{Number((t.lots - closedLots(t)).toFixed(4))}ロット</span></b><span className="num">{price(t.entry_price)}</span></span>
            <span className="m num">{toJstInput(t.entry_at).replace("T", " ")}　{t.hold === "days" ? "数日" : "数時間"}の予定　{t.stop_loss === null ? <span className="dn">損切りが未設定</span> : `損切り ${price(t.stop_loss)}`}</span>
          </button>
        ))}
      </section>
      <p className="m full">このアプリは記録と計算のための道具で、利益を保証するものではありません。計算結果は、注文する前に取引業者の画面でも確認してください。</p>
    </>
  );
}
