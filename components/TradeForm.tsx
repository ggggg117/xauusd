"use client";
import { useEffect, useRef, useState } from "react";
import { balance, checkTrade, closedLots, exitPnl, fromJstInput, toJstInput, todayStatus, tradePnl } from "../lib/calc.ts";
import { money, parseNum, tone } from "../lib/format.ts";
import { shrink } from "../lib/image.ts";
import type { Store } from "../lib/store.ts";
import type { Hold, Side, Trade, TradeImage } from "../lib/types.ts";
import { message, type Ctx } from "./App.tsx";
import { lastRate } from "./LotCalc.tsx";
import { Chips, Num, Seg } from "./ui.tsx";

interface ExitDraft { id: string; at: string; price: string; lots: string; commission: string; swap: string; usdjpy: string; override: string }
const str = (n: number | null) => (n === null ? "" : String(n));

const Picture = ({ store, image, onDelete }: { store: Store; image: TradeImage; onDelete: () => void }) => {
  const [src, setSrc] = useState("");
  const [bad, setBad] = useState(false);
  useEffect(() => {
    let u = "", off = false;
    store.getImage(image.storage_path).then((b) => { if (!off) setSrc((u = URL.createObjectURL(b))); }, () => setBad(true));
    return () => { off = true; if (u) URL.revokeObjectURL(u); };
  }, [store, image.storage_path]);
  return <div>{src ? <a href={src} target="_blank" rel="noreferrer"><img src={src} alt="チャート画像" /></a> : <p className="m">{bad ? "画像を読み込めません" : "読み込んでいます"}</p>}<button type="button" className="link" onClick={onDelete}>この画像を外す</button></div>;
};

export default function TradeForm({ data, store, save, target, onClose }: Ctx & { target: Trade | { day?: string }; onClose: () => void }) {
  const s = data.settings, c = s.account_currency, old = "id" in target ? target : null;
  const dlg = useRef<HTMLDialogElement>(null);
  const nowTime = toJstInput(new Date());
  const day = "day" in target ? target.day : undefined;
  const [d, setD] = useState(() => ({
    side: (old?.side ?? 1) as Side,
    hold: (old?.hold ?? (s.trade_style === "days" ? "days" : "hours")) as Hold,
    lots: old ? String(old.lots) : String(s.min_lot),
    at: old ? toJstInput(old.entry_at) : day ? `${day}T${nowTime.slice(11)}` : nowTime,
    price: str(old?.entry_price ?? null), sl: str(old?.stop_loss ?? null), tp: str(old?.take_profit ?? null),
    reason: old?.reason_tags ?? [], emotion: old?.emotion_tags ?? [], rules: old?.followed_rules ?? null, reflection: old?.reflection ?? "",
    exits: (old?.exits ?? []).map((e): ExitDraft => ({ id: e.id, at: toJstInput(e.exit_at), price: String(e.exit_price), lots: String(e.lots), commission: e.commission_usd ? String(e.commission_usd) : "", swap: e.swap_usd ? String(e.swap_usd) : "", usdjpy: str(e.usdjpy), override: str(e.pnl_override) })),
    removed: [] as string[],
  }));
  const [{ id, created_at }] = useState(() => old ?? { id: crypto.randomUUID() as string, created_at: new Date().toISOString() });
  const [files, setFiles] = useState<{ id: string; file: File; url: string }[]>([]);
  const [dirty, setDirty] = useState(false);
  const [ask, setAsk] = useState<"" | "close" | "delete">("");
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { dlg.current?.showModal(); }, []);

  const set = (p: Partial<typeof d>) => { setD((x) => ({ ...x, ...p })); setDirty(true); setErrors([]); };
  const setExit = (i: number, p: Partial<ExitDraft>) => set({ exits: d.exits.map((e, j) => (j === i ? { ...e, ...p } : e)) });
  const when = (v: string) => (v ? fromJstInput(v) : "");
  const trade: Trade = {
    id, created_at, side: d.side, hold: d.hold, lots: parseNum(d.lots) ?? 0, contract_size: old?.contract_size ?? s.contract_size,
    entry_at: when(d.at), entry_price: parseNum(d.price) ?? 0, stop_loss: parseNum(d.sl), take_profit: parseNum(d.tp),
    reason_tags: d.reason, emotion_tags: d.emotion, followed_rules: d.rules, reflection: d.reflection.trim(),
    exits: d.exits.map((e) => ({ id: e.id, exit_at: when(e.at), exit_price: parseNum(e.price) ?? 0, lots: parseNum(e.lots) ?? 0, commission_usd: parseNum(e.commission) ?? 0, swap_usd: parseNum(e.swap) ?? 0, usdjpy: parseNum(e.usdjpy), pnl_override: parseNum(e.override) })),
    images: (old?.images ?? []).filter((i) => !d.removed.includes(i.id)),
  };
  // 損切りになったときの損失と、残高に対する割合
  const rate = c === "USD" ? 1 : (d.exits.map((e) => parseNum(e.usdjpy)).find((x) => x) ?? lastRate(data));
  const risk = trade.stop_loss !== null && trade.entry_price > 0 && rate ? (trade.entry_price - trade.stop_loss) * d.side * trade.lots * trade.contract_size * rate : 0;
  const bal = balance(data), pct = bal > 0 ? (risk / bal) * 100 : 0;
  const stop = old ? [] : todayStatus(data).stop;

  const close = () => (dirty ? setAsk("close") : onClose());
  const addExit = () => {
    const left = Number((trade.lots - closedLots(trade)).toFixed(4));
    set({ exits: [...d.exits, { id: crypto.randomUUID(), at: d.at > nowTime ? d.at : nowTime, price: "", lots: left > 0 ? String(left) : "", commission: "", swap: "", usdjpy: str(lastRate(data)), override: "" }] });
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const bad = [
      ...(!d.at || d.exits.some((x) => !x.at) ? ["日時を入れてください"] : checkTrade(trade, s)),
      ...([["損切り", d.sl], ["利確", d.tp], ...d.exits.flatMap((x) => [["手数料", x.commission], ["スワップ", x.swap], ["USDJPY", x.usdjpy], ["損益の手入力", x.override]])] as [string, string][])
        .filter(([, v]) => v.trim() !== "" && parseNum(v) === null).map(([n]) => `${n}は数字で入れてください`),
    ];
    if (bad.length) return setErrors(bad);
    setBusy(true);
    try {
      const small = await Promise.all(files.map(async (f) => ({ id: f.id, blob: await shrink(f.file) })));
      await save(async () => {
        await store.saveTrade(trade);
        for (const i of old?.images ?? []) if (d.removed.includes(i.id)) await store.deleteImage(i);
        for (const f of small) await store.addImage(id, f.blob, f.id);
      });
      onClose();
    } catch (x) { setErrors([message(x)]); setBusy(false); }
  };
  const remove = async () => {
    setBusy(true);
    try { await save(() => store.deleteTrade(old!), "取引を削除しました"); onClose(); } catch (x) { setErrors([message(x)]); setBusy(false); setAsk(""); }
  };

  return (
    <dialog ref={dlg} aria-label={old ? "取引を編集" : "取引を記録"} onCancel={(e) => { e.preventDefault(); close(); }}>
      <form className="dlg" onSubmit={submit} noValidate>
        <header className="row" style={{ alignItems: "center" }}><h2>{old ? "取引を編集" : "取引を記録"}</h2><button type="button" className="btn" onClick={close}>閉じる</button></header>
        <div className="body">
          {stop.length > 0 && <p className="stop"><b>今日は終了</b>{stop.join("。")}。すでにした取引の記録だけにしましょう。</p>}
          <div className="grid2">
            <Seg label="売買" value={d.side} options={[[1, "買い"], [-1, "売り"]]} onChange={(side) => set({ side: side as Side })} />
            <Seg label="持つ予定" value={d.hold} options={[["hours", "数時間"], ["days", "数日"]]} onChange={(hold) => set({ hold: hold as Hold })} />
            <Num label="ロット" value={d.lots} onChange={(lots) => set({ lots })} />
            <Num label="エントリー価格" value={d.price} onChange={(price) => set({ price })} />
            <label className="full">エントリー日時（日本時間）<input type="datetime-local" value={d.at} onChange={(e) => set({ at: e.target.value })} /></label>
            <Num label="損切り価格" value={d.sl} onChange={(sl) => set({ sl })} />
            <Num label="利確価格" value={d.tp} onChange={(tp) => set({ tp })} />
          </div>
          {risk > 0 && <p className={`num ${pct > s.risk_pct ? "dn" : "m"}`}>損切りになると{money(risk, c)}の損失で、残高の{pct.toFixed(1)}%{pct > s.risk_pct && `。許容リスク${s.risk_pct}%を超えています`}</p>}
          <Chips label="エントリーした理由" all={s.reason_tags} value={d.reason} onChange={(reason) => set({ reason })} />
          <Chips label="そのときの感情" all={s.emotion_tags} value={d.emotion} onChange={(emotion) => set({ emotion })} />
          <div style={{ display: "grid", gap: 12 }}>
            <div className="row"><h2>決済</h2>{d.exits.length > 0 && <b className={`num ${tone(tradePnl(trade, s))}`}>{money(tradePnl(trade, s), c, true)}</b>}</div>
            {d.exits.length === 0 && <p className="m">まだ保有中なら、このまま保存できます。</p>}
            {d.exits.map((e, i) => {
              const p = trade.exits[i].exit_price > 0 || trade.exits[i].pnl_override !== null ? exitPnl(trade, trade.exits[i], s) : null;
              return (
                <div className="exit" key={e.id}>
                  <div className="grid2">
                    <label className="full">決済日時（日本時間）<input type="datetime-local" value={e.at} onChange={(x) => setExit(i, { at: x.target.value })} /></label>
                    <Num label="決済価格" value={e.price} onChange={(price) => setExit(i, { price })} />
                    <Num label="決済ロット" value={e.lots} onChange={(lots) => setExit(i, { lots })} />
                    {c === "JPY" && <Num label="決済時のUSDJPY" value={e.usdjpy} onChange={(usdjpy) => setExit(i, { usdjpy })} />}
                    <div className="lab">損益<b className={`num ${p === null ? "" : tone(p)}`} style={{ fontSize: 19, paddingTop: 8 }}>{p === null ? "未計算" : money(p, c, true)}</b></div>
                  </div>
                  <details open={!!(e.commission || e.swap || e.override)}><summary>手数料、スワップ、損益の手入力</summary>
                    <div className="grid2">
                      <Num label="手数料（ドル）" value={e.commission} onChange={(commission) => setExit(i, { commission })} />
                      <Num label="スワップ（ドル、支払いはマイナス）" value={e.swap} onChange={(swap) => setExit(i, { swap })} />
                      <div className="full"><Num label={`損益の手入力（${c === "JPY" ? "円" : "ドル"}）。入れると計算より優先します`} value={e.override} onChange={(override) => setExit(i, { override })} /></div>
                    </div>
                  </details>
                  <button type="button" className="link" style={{ justifySelf: "start" }} onClick={() => set({ exits: d.exits.filter((_, j) => j !== i) })}>この決済を消す</button>
                </div>
              );
            })}
            <button type="button" className="btn" onClick={addExit}>{d.exits.length ? "分割決済を追加" : "決済を追加"}</button>
          </div>
          <Seg label="自分のルールを守ったか" value={d.rules} options={[[true, "守った"], [false, "破った"]]} onChange={(v) => set({ rules: d.rules === v ? null : (v as boolean) })} />
          <label>反省メモ<textarea value={d.reflection} onChange={(e) => set({ reflection: e.target.value })} /></label>
          <div style={{ display: "grid", gap: 10 }}>
            <label>チャート画像<input type="file" accept="image/*" multiple onChange={(e) => { const f = [...(e.target.files ?? [])].map((file) => ({ id: crypto.randomUUID(), file, url: URL.createObjectURL(file) })); setFiles((x) => [...x, ...f]); setDirty(true); e.target.value = ""; }} /></label>
            <div className="imgs">
              {trade.images.map((i) => <Picture key={i.id} store={store} image={i} onDelete={() => set({ removed: [...d.removed, i.id] })} />)}
              {files.map((f) => <div key={f.id}><img src={f.url} alt="追加する画像" /><button type="button" className="link" onClick={() => setFiles((x) => x.filter((y) => y.id !== f.id))}>この画像を外す</button></div>)}
            </div>
          </div>
          {old && ask !== "delete" && <button type="button" className="btn danger" onClick={() => setAsk("delete")}>この取引を削除</button>}
        </div>
        <footer>
          {errors.length > 0 && <ul className="err" role="alert">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          {ask === "close" ? <><p>入力した内容を保存せずに閉じますか？</p><div className="btns"><button type="button" className="btn danger" onClick={onClose}>保存せずに閉じる</button><button type="button" className="btn" onClick={() => setAsk("")}>入力に戻る</button></div></>
            : ask === "delete" ? <><p>この取引と画像を削除します。元には戻せません。</p><div className="btns"><button type="button" className="btn danger" disabled={busy} onClick={remove}>削除する</button><button type="button" className="btn" onClick={() => setAsk("")}>やめる</button></div></>
            : <button className="btn main-btn" disabled={busy}>{busy ? "保存しています" : "保存"}</button>}
        </footer>
      </form>
    </dialog>
  );
}
