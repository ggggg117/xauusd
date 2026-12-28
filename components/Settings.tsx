"use client";
import { useState } from "react";
import { fromJstInput, toJstInput } from "../lib/calc.ts";
import { makeBackup, parseBackup, restoreBackup } from "../lib/backup.ts";
import { money, parseNum, tone } from "../lib/format.ts";
import { supabase } from "../lib/store.ts";
import type { Settings as S } from "../lib/types.ts";
import { message, type Ctx } from "./App.tsx";
import { Num, Seg } from "./ui.tsx";

const presets: Record<string, [number, number, string]> = {
  micro1: [1, 0.1, "マイクロ（1オンス、最小0.1）"],
  micro001: [1, 0.01, "マイクロ（1オンス、最小0.01）"],
  standard: [100, 0.01, "スタンダード（100オンス、最小0.01）"],
};
const numeric = ["initial_balance", "contract_size", "min_lot", "risk_pct", "daily_loss_pct", "max_loss_streak", "max_trades_per_day"] as const;
const names: Record<(typeof numeric)[number], string> = { initial_balance: "初期残高", contract_size: "1ロットのオンス数", min_lot: "最小ロット", risk_pct: "1回の許容リスク（%）", daily_loss_pct: "1日の損失上限（%）", max_loss_streak: "連敗ストップ（回）", max_trades_per_day: "1日の最大取引数（回）" };

export default function Settings({ data, store, save }: Ctx) {
  const s = data.settings;
  const [n, setN] = useState(() => Object.fromEntries(numeric.map((k) => [k, String(s[k])])) as Record<(typeof numeric)[number], string>);
  const [o, setO] = useState({ trade_style: s.trade_style, account_currency: s.account_currency, day_boundary: s.day_boundary, goal: s.monthly_goal === null ? "" : String(s.monthly_goal), reason: s.reason_tags.join("、"), emotion: s.emotion_tags.join("、") });
  const [errors, setErrors] = useState<string[]>([]);
  const [cash, setCash] = useState({ kind: 1 as 1 | -1, amount: "", at: toJstInput(new Date()), note: "" });
  const [cashError, setCashError] = useState("");
  const [file, setFile] = useState<{ msg: string; bad?: boolean } | null>(null);
  const c = s.account_currency;
  const preset = Object.entries(presets).find(([, [oz, lot]]) => parseNum(n.contract_size) === oz && parseNum(n.min_lot) === lot)?.[0] ?? "custom";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const bad: string[] = [], next = {} as Record<(typeof numeric)[number], number>;
    for (const k of numeric) {
      const v = parseNum(n[k]);
      if (v === null || v <= 0) bad.push(`${names[k]}は0より大きい数字にしてください`);
      else if (k.endsWith("_pct") && v > 100) bad.push(`${names[k]}は100以下にしてください`);
      else if (k.startsWith("max_") && !Number.isInteger(v)) bad.push(`${names[k]}は整数にしてください`);
      else next[k] = v;
    }
    const goal = parseNum(o.goal);
    if (o.goal.trim() && (goal === null || goal <= 0)) bad.push("月間目標は0より大きい数字にしてください");
    setErrors(bad);
    if (bad.length) return;
    const tags = (v: string) => [...new Set(v.split(/[、,，\n]/).map((x) => x.trim()).filter(Boolean))];
    const v: S = { ...next, trade_style: o.trade_style, account_currency: o.account_currency, day_boundary: o.day_boundary, monthly_goal: goal, reason_tags: tags(o.reason), emotion_tags: tags(o.emotion) };
    try { await save(() => store.saveSettings(v)); } catch (x) { setErrors([message(x)]); }
  };
  const addCash = async (e: React.FormEvent) => {
    e.preventDefault();
    const a = parseNum(cash.amount);
    if (!a || a <= 0) return setCashError("金額を入れてください");
    if (!cash.at) return setCashError("日時を入れてください");
    try {
      await save(() => store.saveCash({ id: crypto.randomUUID(), at: fromJstInput(cash.at), amount: a * cash.kind, note: cash.note.trim() }));
      setCash({ ...cash, amount: "", note: "" }); setCashError("");
    } catch (x) { setCashError(message(x)); }
  };
  const download = async () => {
    try {
      const url = URL.createObjectURL(new Blob([JSON.stringify(await makeBackup(store))], { type: "application/json" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: `gold-backup-${toJstInput(new Date()).slice(0, 10)}.json` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setFile({ msg: "バックアップを書き出しました" });
    } catch (x) { setFile({ msg: message(x), bad: true }); }
  };
  const restore = async (f?: File) => {
    if (!f) return;
    try {
      const b = parseBackup(await f.text());
      await save(() => restoreBackup(store, b), "バックアップを読み込みました");
      setFile({ msg: `取引${b.data.trades.length}件、入出金${b.data.cashFlows.length}件を読み込みました` });
    } catch (x) { setFile({ msg: message(x), bad: true }); }
  };

  return (
    <>
      <form className="card" style={{ display: "grid", gap: 16 }} onSubmit={submit} noValidate>
        <h2>口座とルール</h2>
        <div className="grid2">
          <label className="full">口座タイプ
            <select value={preset} onChange={(e) => { const p = presets[e.target.value]; if (p) setN({ ...n, contract_size: String(p[0]), min_lot: String(p[1]) }); }}>
              {Object.entries(presets).map(([k, p]) => <option key={k} value={k}>{p[2]}</option>)}
              <option value="custom" disabled={preset !== "custom"}>その他（下の数字を直接入れる）</option>
            </select>
          </label>
          {numeric.map((k) => <Num key={k} label={names[k]} value={n[k]} onChange={(v) => setN({ ...n, [k]: v })} />)}
          <Num label="月間目標（空欄でなし）" value={o.goal} onChange={(goal) => setO({ ...o, goal })} />
        </div>
        <p className="m">1ロットのオンス数と最小ロットは、MT4／MT5の銘柄の仕様で確認してください。変更しても、過去の取引の損益は変わりません。</p>
        <Seg label="よく持つ長さ" value={o.trade_style} options={[["hours", "数時間"], ["days", "数日"], ["both", "両方"]]} onChange={(v) => setO({ ...o, trade_style: v as S["trade_style"] })} />
        <Seg label="口座通貨" value={o.account_currency} options={[["JPY", "円"], ["USD", "ドル"]]} onChange={(v) => setO({ ...o, account_currency: v as S["account_currency"] })} />
        <Seg label="1日の区切り" value={o.day_boundary} options={[["jst_midnight", "日本時間0時"], ["ny_close", "NY市場の終了"]]} onChange={(v) => setO({ ...o, day_boundary: v as S["day_boundary"] })} />
        <label>エントリー理由の候補（、で区切る）<textarea value={o.reason} onChange={(e) => setO({ ...o, reason: e.target.value })} /></label>
        <label>感情の候補（、で区切る）<textarea value={o.emotion} onChange={(e) => setO({ ...o, emotion: e.target.value })} /></label>
        {errors.length > 0 && <ul className="err" role="alert">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        <button className="btn main-btn">設定を保存</button>
      </form>

      <form className="card" style={{ display: "grid", gap: 14 }} onSubmit={addCash} noValidate>
        <h2>入金と出金</h2>
        <p className="m">損益とは別に残高へ反映します。最初に入れたお金は「初期残高」に入れてください。</p>
        <div className="grid2">
          <Seg label="種類" value={cash.kind} options={[[1, "入金"], [-1, "出金"]]} onChange={(v) => setCash({ ...cash, kind: v as 1 | -1 })} />
          <Num label={`金額（${c === "JPY" ? "円" : "ドル"}）`} value={cash.amount} onChange={(amount) => { setCash({ ...cash, amount }); setCashError(""); }} />
          <label>日時（日本時間）<input type="datetime-local" value={cash.at} onChange={(e) => setCash({ ...cash, at: e.target.value })} /></label>
          <label>メモ<input value={cash.note} onChange={(e) => setCash({ ...cash, note: e.target.value })} /></label>
        </div>
        {cashError && <p className="err" role="alert">{cashError}</p>}
        <button className="btn">追加</button>
        <ul>{[...data.cashFlows].sort((a, b) => b.at.localeCompare(a.at)).map((x) => (
          <li key={x.id} className="row trade" style={{ alignItems: "center" }}><span className="num">{toJstInput(x.at).slice(0, 10)}　<b className={tone(x.amount)}>{money(x.amount, c, true)}</b>　<span className="m">{x.note}</span></span><button type="button" className="link" onClick={() => save(() => store.deleteCash(x.id), "削除しました").catch((e) => setCashError(message(e)))}>削除</button></li>
        ))}</ul>
      </form>

      <section className="card" style={{ display: "grid", gap: 12 }}>
        <h2>バックアップ</h2>
        <p className="m">設定、取引、画像、入出金、メモを1つのファイルに保存します。読み込むと同じ記録は上書きし、他の記録は残します。</p>
        <button className="btn" onClick={download}>ファイルに書き出す</button>
        <label>ファイルから読み込む<input type="file" accept="application/json,.json" onChange={(e) => { restore(e.target.files?.[0]); e.target.value = ""; }} /></label>
        {file && <p className={file.bad ? "err" : "m"} role="status">{file.msg}</p>}
      </section>
      {supabase && <button className="btn" onClick={() => supabase!.auth.signOut()}>ログアウト</button>}
    </>
  );
}
