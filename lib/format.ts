import type { Currency } from "./types.ts";

/** 全角の数字やカンマも受け付ける。空欄や数字でないものはnull */
export const parseNum = (v: string): number | null => {
  const s = v.normalize("NFKC").replace(/[,\s]/g, "").replace(/[−ー–]/g, "-");
  const n = Number(s);
  return s === "" || !Number.isFinite(n) ? null : n;
};

export const money = (n: number, c: Currency, sign = false) => {
  const a = Math.abs(n).toLocaleString("ja-JP", c === "JPY" ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const zero = Number(a.replace(/,/g, "")) === 0;
  const s = zero ? "" : n < 0 ? "-" : sign ? "+" : "";
  return c === "JPY" ? `${s}${a}円` : `${s}$${a}`;
};

export const tone = (n: number) => (n > 0 ? "up" : n < 0 ? "dn" : "");
export const price = (n: number) => n.toLocaleString("ja-JP", { minimumFractionDigits: 2, maximumFractionDigits: 3 });
export const jaDay = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return `${m}月${d}日（${"日月火水木金土"[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}）`;
};
