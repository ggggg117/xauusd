import { test } from "node:test";
import assert from "node:assert/strict";
import { balance, byDay, checkTrade, dayOf, exitPnl, fromJstInput, lotSize, stats, sumDays, toJstInput, todayStatus } from "./calc.ts";
import { defaultSettings, type Exit, type Settings, type Trade } from "./types.ts";

const usd: Settings = { ...defaultSettings, account_currency: "USD", initial_balance: 1000, contract_size: 100, min_lot: 0.01 };
let n = 0;
const ex = (o: Partial<Exit>): Exit => ({ id: `e${++n}`, exit_at: "2026-12-21T03:00:00.000Z", exit_price: 4200, lots: 0.1, commission_usd: 0, swap_usd: 0, usdjpy: null, pnl_override: null, ...o });
const tr = (o: Partial<Trade>): Trade => ({ id: `t${++n}`, created_at: "2026-12-21T01:00:00.000Z", side: 1, lots: 0.1, contract_size: 100, hold: "hours", entry_at: "2026-12-21T01:00:00.000Z", entry_price: 4200, stop_loss: null, take_profit: null, reason_tags: [], emotion_tags: [], followed_rules: null, reflection: "", exits: [], images: [], ...o });
const buy = tr({ exits: [ex({ exit_price: 4208.5 })] });
const sell = tr({ side: -1, lots: 0.05, entry_price: 4210, exits: [ex({ exit_at: "2026-12-21T05:00:00.000Z", exit_price: 4216, lots: 0.05 })] });

test("仕様テスト1：買い0.10ロット 4200.00→4208.50 = +85.00ドル", () => assert.equal(exitPnl(buy, buy.exits[0], usd), 85));
test("仕様テスト2：売り0.05ロット 4210.00→4216.00 = -30.00ドル", () => assert.equal(exitPnl(sell, sell.exits[0], usd), -30));
test("仕様テスト3：合計+55、勝率50%、PF2.83、最大DD30ドル(2.76%)", () => {
  const s = stats([sell, buy], usd);
  assert.deepEqual([s.total, s.winRate, s.profitFactor, s.maxDrawdown, s.maxDrawdownPct], [55, 50, 2.83, 30, 2.76]);
});
test("仕様テスト4：残高10万円、1%、損切り5ドル、USDJPY150 = 0.01ロット", () => {
  const r = lotSize({ balance: 100000, riskPct: 1, stopUsd: 5, usdjpy: 150, contractSize: 100, minLot: 0.01, currency: "JPY" })!;
  assert.deepEqual([r.lots, r.loss, r.allowed], [0.01, 750, 1000]);
});
test("残高1万円：マイクロ0.1ロットでは届かず、必要な残高を出す", () => {
  const r = lotSize({ balance: 10000, riskPct: 1, stopUsd: 39.2, usdjpy: 162.65, contractSize: 1, minLot: 0.1, currency: "JPY" })!;
  assert.deepEqual([r.lots, r.minLoss, r.neededBalance], [0, 637.59, 63759]);
});
test("ちょうど割り切れるロットを切り下げすぎない", () => {
  const r = lotSize({ balance: 10000, riskPct: 3, stopUsd: 10, usdjpy: 100, contractSize: 1, minLot: 0.1, currency: "JPY" })!;
  assert.equal(r.lots, 0.3);
});
test("ドル口座ではUSDJPYを使わない。0や空欄は計算しない", () => {
  assert.equal(lotSize({ balance: 1000, riskPct: 1, stopUsd: 10, usdjpy: null, contractSize: 100, minLot: 0.01, currency: "USD" })!.lots, 0.01);
  assert.equal(lotSize({ balance: 1000, riskPct: 1, stopUsd: 0, usdjpy: 150, contractSize: 100, minLot: 0.01, currency: "JPY" }), null);
});
test("手数料は引き、スワップは足し、円に換算する", () => {
  const t = tr({ contract_size: 1, exits: [ex({ exit_price: 4240, commission_usd: 0.5, swap_usd: -0.3, usdjpy: 150 })] });
  assert.equal(exitPnl(t, t.exits[0], defaultSettings), 480); // (4.0-0.5-0.3)×150
});
test("手入力の損益を優先し、USDJPYがなければ計算しない", () => {
  const t = tr({ exits: [ex({ pnl_override: -123 }), ex({})] });
  assert.equal(exitPnl(t, t.exits[0], defaultSettings), -123);
  assert.equal(exitPnl(t, t.exits[1], defaultSettings), null);
});
test("日付：日本時間0時と、NY終了(夏は6時、冬は7時)の区切り", () => {
  assert.equal(dayOf("2026-12-21T14:59:00Z", "jst_midnight"), "2026-12-21");
  assert.equal(dayOf("2026-12-21T15:00:00Z", "jst_midnight"), "2026-12-22");
  assert.equal(dayOf("2026-12-21T21:59:00Z", "ny_close"), "2026-12-21");
  assert.equal(dayOf("2026-12-21T22:00:00Z", "ny_close"), "2026-12-22");
  assert.equal(dayOf("2026-07-21T20:59:00Z", "ny_close"), "2026-07-21");
  assert.equal(dayOf("2026-07-21T21:00:00Z", "ny_close"), "2026-07-22");
});
test("日本時間の入力とUTCの変換が往復で一致する", () => {
  assert.equal(fromJstInput("2027-01-01T00:30"), "2026-12-31T15:30:00.000Z");
  assert.equal(toJstInput("2026-12-31T15:30:00.000Z"), "2027-01-01T00:30");
});
test("分割決済は決済した日ごとに損益を分ける。保有分は入れない", () => {
  const t = tr({ lots: 0.3, exits: [ex({ exit_price: 4210 }), ex({ exit_at: "2026-12-22T03:00:00.000Z", exit_price: 4190 })] });
  const d = byDay([t], usd);
  assert.deepEqual([d["2026-12-21"].pnl, d["2026-12-22"].pnl, sumDays(d, "2026-12")], [100, -100, 0]);
  assert.equal(stats([t], usd).count, 0);
});
test("入出金は残高に入れるが、損益には入れない", () => {
  const d = { settings: usd, trades: [buy], cashFlows: [{ id: "c", at: "2026-12-20T00:00:00.000Z", amount: 500, note: "" }] };
  assert.equal(balance(d), 1585);
  assert.equal(balance(d, "2026-12-21"), 1500);
  assert.equal(sumDays(byDay(d.trades, usd), "2026"), 85);
});
const now = new Date("2026-12-21T06:00:00Z");
const lose = (h: number, p = 4199) => tr({ exits: [ex({ exit_at: `2026-12-21T0${h}:00:00.000Z`, exit_price: p })] });
test("今日は終了：損失上限にちょうど達したとき(1000ドルの3%=30ドル)", () => {
  assert.deepEqual(todayStatus({ settings: usd, trades: [sell], cashFlows: [] }, now).stop, ["1日の損失上限に達しました"]);
  assert.equal(todayStatus({ settings: usd, trades: [lose(3)], cashFlows: [] }, now).room, 20);
});
test("今日は終了：3連敗。間に勝ちが入れば数え直し、翌日は解除", () => {
  const s = { ...usd, daily_loss_pct: 50 };
  const c = { settings: s, trades: [lose(2), lose(3), lose(4)], cashFlows: [] };
  assert.deepEqual(todayStatus(c, now).stop, ["3連敗しています"]);
  assert.equal(todayStatus({ ...c, trades: [lose(2), lose(3), lose(4, 4201), lose(5)] }, now).streak, 1);
  assert.deepEqual(todayStatus(c, new Date("2026-12-22T06:00:00Z")).stop, []);
});
test("同じ時刻に決済した取引は、登録した順に連敗を数える", () => {
  const at = (m: number, p: number) => tr({ created_at: `2026-12-21T04:0${m}:00.000Z`, exits: [ex({ exit_price: p })] });
  const d = { settings: { ...usd, daily_loss_pct: 50 }, trades: [at(3, 4199), at(1, 4201), at(4, 4199), at(2, 4199)], cashFlows: [] };
  assert.equal(todayStatus(d, now).streak, 3);
});
test("円口座の損益は1円単位に丸める", () => {
  const t = tr({ contract_size: 1, exits: [ex({ exit_price: 4215, usdjpy: 162.65 })] });
  assert.equal(exitPnl(t, t.exits[0], defaultSettings), 244);
});
test("今日は終了：取引回数が上限に達したとき", () =>
  assert.equal(todayStatus({ settings: { ...usd, max_trades_per_day: 2 }, trades: [buy, tr({})], cashFlows: [] }, now).stop.length, 1));
test("入力ミスを見つける", () => {
  assert.equal(checkTrade(tr({ stop_loss: 4210 }), usd).length, 1);
  assert.equal(checkTrade(tr({ side: -1, stop_loss: 4210, take_profit: 4190 }), usd).length, 0);
  assert.equal(checkTrade(tr({ exits: [ex({}), ex({})] }), usd).length, 1);
  assert.equal(checkTrade(tr({ exits: [ex({ exit_at: "2026-12-20T00:00:00.000Z" })] }), usd).length, 1);
  assert.equal(checkTrade(tr({ exits: [ex({})] }), defaultSettings).length, 1);
});
