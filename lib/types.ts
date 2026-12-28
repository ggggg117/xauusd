export type Side = 1 | -1; // 買い=1 / 売り=-1
export type Hold = "hours" | "days";
export type Currency = "JPY" | "USD";
export type DayBoundary = "jst_midnight" | "ny_close";

export interface Settings {
  trade_style: "hours" | "days" | "both";
  account_currency: Currency;
  initial_balance: number;
  contract_size: number; // 1ロットのオンス数
  min_lot: number;
  risk_pct: number;
  daily_loss_pct: number;
  max_loss_streak: number;
  max_trades_per_day: number;
  monthly_goal: number | null;
  day_boundary: DayBoundary;
  reason_tags: string[];
  emotion_tags: string[];
}

export interface Exit {
  id: string;
  exit_at: string; // UTCのISO形式
  exit_price: number;
  lots: number;
  commission_usd: number; // 払った額を正の数で
  swap_usd: number; // 受け取りは正、支払いは負
  usdjpy: number | null;
  pnl_override: number | null; // 口座通貨での手入力
}

export interface Trade {
  id: string;
  created_at: string; // 同じ時刻に決済した取引の順番を決めるのに使う
  side: Side;
  lots: number;
  contract_size: number; // 取引した時点の値を残す
  hold: Hold;
  entry_at: string;
  entry_price: number;
  stop_loss: number | null;
  take_profit: number | null;
  reason_tags: string[];
  emotion_tags: string[];
  followed_rules: boolean | null;
  reflection: string;
  exits: Exit[];
  images: TradeImage[];
}

export interface TradeImage {
  id: string;
  storage_path: string;
}

export interface CashFlow {
  id: string;
  at: string;
  amount: number; // 入金は正、出金は負
  note: string;
}

export interface Data {
  settings: Settings;
  trades: Trade[];
  cashFlows: CashFlow[];
  dayNotes: Record<string, string>; // "2026-12-28" → メモ
}

export const defaultSettings: Settings = {
  trade_style: "both",
  account_currency: "JPY",
  initial_balance: 10000,
  contract_size: 1,
  min_lot: 0.1,
  risk_pct: 1,
  daily_loss_pct: 3,
  max_loss_streak: 3,
  max_trades_per_day: 5,
  monthly_goal: null,
  day_boundary: "jst_midnight",
  reason_tags: ["押し目買い", "戻り売り", "サポート", "レジスタンス", "ブレイク", "指標のあと", "逆張り"],
  emotion_tags: ["冷静", "迷い", "焦り", "取り返したい", "自信あり"],
};
