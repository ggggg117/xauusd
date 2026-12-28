"use client";
import { useState } from "react";
import { balance, lotSize } from "../lib/calc.ts";
import { money, parseNum } from "../lib/format.ts";
import type { Data } from "../lib/types.ts";
import { Num } from "./ui.tsx";

export const lastRate = (d: Data) =>
  d.trades.flatMap((t) => t.exits).filter((e) => e.usdjpy !== null).sort((a, b) => b.exit_at.localeCompare(a.exit_at))[0]?.usdjpy ?? null;

export default function LotCalc({ data }: { data: Data }) {
  const s = data.settings, c = s.account_currency;
  const [bal, setBal] = useState<string | null>(null);
  const [risk, setRisk] = useState<string | null>(null);
  const [stop, setStop] = useState("");
  const [fx, setFx] = useState<string | null>(null);
  const v = { bal: bal ?? String(Math.max(0, balance(data))), risk: risk ?? String(s.risk_pct), fx: fx ?? String(lastRate(data) ?? "") };
  const pct = parseNum(v.risk), b = parseNum(v.bal);
  const r = lotSize({ balance: b ?? 0, riskPct: pct ?? 0, stopUsd: parseNum(stop) ?? 0, usdjpy: parseNum(v.fx), contractSize: s.contract_size, minLot: s.min_lot, currency: c });
  return (
    <section className="card"><h3>ロット計算</h3>
      <div className="grid2">
        <Num label={`口座残高（${c === "JPY" ? "円" : "ドル"}）`} value={v.bal} onChange={setBal} />
        <Num label="許容リスク（%）" value={v.risk} onChange={setRisk} />
        <Num label="損切り幅（ドル）" value={stop} onChange={setStop} placeholder="例 39" />
        {c === "JPY" && <Num label="USDJPY" value={v.fx} onChange={setFx} placeholder="例 162.65" />}
      </div>
      <div style={{ marginTop: 14 }} aria-live="polite">
        {!r ? <p className="m">損切り幅{c === "JPY" && "とUSDJPY"}を入れると計算します。損切り幅は、数時間持つなら4時間足、数日持つなら日足のATRの1.5倍が目安です。</p>
          : r.lots > 0 ? <><p className="big num">{r.lots}ロット</p><p className="m num">損切りになると{money(r.loss, c)}の損失（許容額 {money(r.allowed, c)}）</p></>
          : <><p className="err"><b>この損切り幅では許容リスクを超えます</b></p>
              <p className="m num">最小の{s.min_lot}ロットでも{money(r.minLoss, c)}の損失で、残高の{((r.minLoss / b!) * 100).toFixed(1)}%です。{pct}%に収めるには、残高が{money(r.neededBalance, c)}必要です。</p></>}
      </div>
    </section>
  );
}
