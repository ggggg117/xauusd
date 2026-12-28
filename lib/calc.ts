import type { CashFlow, Data, DayBoundary, Exit, Settings, Trade } from "./types.ts";

// 小数の誤差（0.1+0.2など）を消してから丸める
const round = (n: number, digits = 2) => {
  const f = 10 ** digits;
  return (Math.sign(n) * Math.round(Math.abs(n) * f + 1e-7)) / f;
};

// ── 日付 ────────────────────────────────────────────
const parts = (at: string | Date, timeZone: string) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }).formatToParts(new Date(at)).map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
};

export const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** 損益をどの日に入れるか。NY終了区切りでは、NY時間17時以降を翌日として扱う */
export const dayOf = (at: string | Date, boundary: DayBoundary) => {
  if (boundary === "jst_midnight") return parts(at, "Asia/Tokyo").date;
  const { date, time } = parts(at, "America/New_York");
  return time >= "17:00" ? addDays(date, 1) : date;
};

/** UTC → 入力欄用の日本時間（2026-12-28T21:30） */
export const toJstInput = (at: string | Date) => {
  const { date, time } = parts(at, "Asia/Tokyo");
  return `${date}T${time}`;
};
export const fromJstInput = (v: string) => new Date(`${v}:00+09:00`).toISOString();

// ── 損益 ────────────────────────────────────────────
export const exitPnlUsd = (t: Trade, e: Exit) =>
  round((e.exit_price - t.entry_price) * e.lots * t.contract_size * t.side - e.commission_usd + e.swap_usd);

/** 口座通貨での損益。円口座でUSDJPYがなければ計算できないのでnull */
export const exitPnl = (t: Trade, e: Exit, s: Settings): number | null => {
  if (e.pnl_override !== null) return e.pnl_override;
  const usd = exitPnlUsd(t, e);
  if (s.account_currency === "USD") return usd;
  return e.usdjpy === null ? null : round(usd * e.usdjpy, 0); // 円口座は1円単位
};

export const closedLots = (t: Trade) => round(t.exits.reduce((a, e) => a + e.lots, 0), 4);
export const isClosed = (t: Trade) => closedLots(t) >= t.lots - 1e-9;
export const tradePnl = (t: Trade, s: Settings) => round(t.exits.reduce((a, e) => a + (exitPnl(t, e, s) ?? 0), 0));
const lastExitAt = (t: Trade) => t.exits.reduce((a, e) => (e.exit_at > a ? e.exit_at : a), "");
/** 決済が早い順。同じ時刻なら、エントリー、登録の順で決める */
const byClose = (a: Trade, b: Trade) =>
  lastExitAt(a).localeCompare(lastExitAt(b)) || a.entry_at.localeCompare(b.entry_at) || a.created_at.localeCompare(b.created_at);

export interface DaySummary {
  pnl: number;
  tradeIds: string[]; // その日に決済があった取引
}

export const byDay = (trades: Trade[], s: Settings) => {
  const days: Record<string, DaySummary> = {};
  for (const t of trades)
    for (const e of t.exits) {
      const d = (days[dayOf(e.exit_at, s.day_boundary)] ??= { pnl: 0, tradeIds: [] });
      d.pnl = round(d.pnl + (exitPnl(t, e, s) ?? 0));
      if (!d.tradeIds.includes(t.id)) d.tradeIds.push(t.id);
    }
  return days;
};

export const sumDays = (days: Record<string, DaySummary>, prefix: string) =>
  round(Object.entries(days).reduce((a, [k, v]) => (k.startsWith(prefix) ? a + v.pnl : a), 0));

/** 入出金を含む残高。untilDayを渡すと、その日が始まる時点の残高になる */
export const balance = (d: Pick<Data, "settings" | "trades" | "cashFlows">, untilDay?: string) => {
  const s = d.settings;
  const before = (at: string) => untilDay === undefined || dayOf(at, s.day_boundary) < untilDay;
  const pnl = d.trades.flatMap((t) => t.exits.filter((e) => before(e.exit_at)).map((e) => exitPnl(t, e, s) ?? 0));
  const cash = d.cashFlows.filter((c: CashFlow) => before(c.at)).map((c) => c.amount);
  return round([...pnl, ...cash].reduce((a, b) => a + b, s.initial_balance));
};

// ── 成績 ────────────────────────────────────────────
export interface Stats {
  count: number; wins: number; losses: number; winRate: number | null;
  avgWin: number | null; avgLoss: number | null; expectancy: number | null;
  profitFactor: number | null; total: number; maxDrawdown: number; maxDrawdownPct: number;
}

/** すべて決済した取引だけを集計する。引き分け(0)は勝率の分母に入れない */
export const stats = (trades: Trade[], s: Settings): Stats => {
  const p = trades.filter(isClosed).sort(byClose).map((t) => tradePnl(t, s));
  const win = p.filter((x) => x > 0), loss = p.filter((x) => x < 0);
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  let equity = s.initial_balance, peak = equity, dd = 0, ddPct = 0;
  for (const x of p) {
    equity += x;
    peak = Math.max(peak, equity);
    dd = Math.max(dd, peak - equity);
    if (peak > 0) ddPct = Math.max(ddPct, ((peak - equity) / peak) * 100);
  }
  return {
    count: p.length, wins: win.length, losses: loss.length,
    winRate: win.length + loss.length ? round((win.length / (win.length + loss.length)) * 100) : null,
    avgWin: win.length ? round(sum(win) / win.length) : null,
    avgLoss: loss.length ? round(sum(loss) / loss.length) : null,
    expectancy: p.length ? round(sum(p) / p.length) : null,
    profitFactor: loss.length ? round(sum(win) / -sum(loss)) : null,
    total: round(sum(p)), maxDrawdown: round(dd), maxDrawdownPct: round(ddPct),
  };
};

// ── 資金管理 ────────────────────────────────────────
export interface LotInput {
  balance: number; riskPct: number; stopUsd: number; usdjpy: number | null;
  contractSize: number; minLot: number; currency: Settings["account_currency"];
}
export interface LotResult {
  lots: number; // 0なら許容リスク内では取引できない
  allowed: number; // 許容損失額
  loss: number; // lotsで損切りになったときの損失
  minLoss: number; // 最小ロットで損切りになったときの損失
  neededBalance: number; // 最小ロットで許容リスクを守るのに必要な残高
}

export const lotSize = (i: LotInput): LotResult | null => {
  const fx = i.currency === "USD" ? 1 : i.usdjpy;
  if (![i.balance, i.riskPct, i.stopUsd, fx, i.contractSize, i.minLot].every((n) => n !== null && Number.isFinite(n) && n > 0)) return null;
  const allowed = (i.balance * i.riskPct) / 100;
  const perLot = i.stopUsd * i.contractSize * fx!;
  const steps = Math.floor(allowed / perLot / i.minLot + 1e-9);
  const lots = round(steps * i.minLot, 4);
  const minLoss = perLot * i.minLot;
  return { lots, allowed: round(allowed), loss: round(lots * perLot), minLoss: round(minLoss), neededBalance: Math.ceil(round((minLoss / i.riskPct) * 100)) };
};

export interface TodayStatus {
  day: string; pnl: number;
  limit: number; // 1日の損失上限
  room: number; // 上限まであといくら負けられるか
  streak: number; entries: number;
  stop: string[]; // 終了の理由。空なら続けてよい
}

export const todayStatus = (d: Pick<Data, "settings" | "trades" | "cashFlows">, now: Date = new Date()): TodayStatus => {
  const s = d.settings, day = dayOf(now, s.day_boundary);
  const pnl = byDay(d.trades, s)[day]?.pnl ?? 0;
  const limit = round((Math.max(0, balance(d, day)) * s.daily_loss_pct) / 100);
  const closed = d.trades.filter((t) => isClosed(t) && dayOf(lastExitAt(t), s.day_boundary) === day).sort(byClose).reverse();
  let streak = 0;
  for (const t of closed) { if (tradePnl(t, s) < 0) streak++; else break; }
  const entries = d.trades.filter((t) => dayOf(t.entry_at, s.day_boundary) === day).length;
  const stop: string[] = [];
  if (pnl < 0 && -pnl >= limit) stop.push("1日の損失上限に達しました");
  if (streak >= s.max_loss_streak) stop.push(`${streak}連敗しています`);
  if (entries >= s.max_trades_per_day) stop.push(`今日の取引が${entries}回になりました`);
  return { day, pnl, limit, room: round(Math.max(0, limit + pnl)), streak, entries, stop };
};

// ── 入力チェック ────────────────────────────────────
export const checkTrade = (t: Trade, s: Settings): string[] => {
  const e: string[] = [];
  if (!(t.lots > 0)) e.push("ロットを入れてください");
  if (!(t.entry_price > 0)) e.push("エントリー価格を入れてください");
  if (t.stop_loss !== null && (t.entry_price - t.stop_loss) * t.side <= 0)
    e.push(t.side === 1 ? "買いの損切りは、エントリー価格より下にしてください" : "売りの損切りは、エントリー価格より上にしてください");
  if (t.take_profit !== null && (t.take_profit - t.entry_price) * t.side <= 0)
    e.push(t.side === 1 ? "買いの利確は、エントリー価格より上にしてください" : "売りの利確は、エントリー価格より下にしてください");
  t.exits.forEach((x, i) => {
    const n = t.exits.length > 1 ? `決済${i + 1}の` : "決済の";
    if (!(x.exit_price > 0)) e.push(`${n}価格を入れてください`);
    if (!(x.lots > 0)) e.push(`${n}ロットを入れてください`);
    if (x.exit_at < t.entry_at) e.push(`${n}日時がエントリーより前になっています`);
    if (s.account_currency === "JPY" && x.usdjpy === null && x.pnl_override === null) e.push(`${n}USDJPYか、損益の手入力が必要です`);
  });
  if (closedLots(t) > t.lots + 1e-9) e.push(`決済ロットの合計（${closedLots(t)}）が、エントリーのロット（${t.lots}）を超えています`);
  return e;
};
