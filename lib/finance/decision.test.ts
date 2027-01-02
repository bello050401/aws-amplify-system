import test from "node:test";
import assert from "node:assert/strict";
import {
  analyze,
  business,
  warehouse,
  threshold,
  projection,
  events,
  cashActual,
  directFlows,
  validPlan,
  type Event,
} from "./decision";
import type { Detail } from "./pl";
import type { FinanceSnapshot } from "./model";
import type { Closing } from "./closing";
import type { Flash } from "./flash";
const d: Detail = {
  month: "2026-10",
  sales: 100,
  returns: 10,
  opening: 30,
  purchases: 20,
  discount: 5,
  closing: 15,
  other: 2,
  interest: 3,
  expenses: { 給与: 10, 外注工賃: 6, 販売手数料: 4 },
  extra: 0,
  loss: 0,
  tax: 4,
};
const m = "2026-11",
  l = {
    month: d.month,
    revenue: 90,
    costOfSales: 30,
    operatingExpenses: 20,
    netIncome: 35,
  };
const s = {
  ledger: {
    balanceSheets: [],
    asOf: "2026-11-28",
    months: [l, { ...l, month: m }],
  },
} as unknown as FinanceSnapshot;
const ds = [d, { ...d, month: m }];
const f: Flash = {
  month: m,
  asOf: "2026-11-30",
  revenue: 110,
  cost: 40,
  items: [
    ["MF計上済み販管費", 20, 20, 20, "帳簿"],
    ["給与", 10, 0, 20, "見込"],
  ],
  freight: { posted: 0, base: [["2026-10", 90, 0]] },
  notes: [],
};
test("break even and margin safeguards", () => {
  assert.equal(threshold(8000000, 3000000, 50).be, 6000000);
  assert.equal(threshold(8000000, 3500000, 50).be, 7000000);
  assert.equal(threshold(8000000, 3000000, 50).safety, 25);
  for (const r of [0, -1, null, 101])
    assert.equal(threshold(10, 5, r).be, null);
});
test("missing and mixed, one-off cost and unchanged inputs", () => {
  const before = JSON.stringify([s, ds, f]);
  assert.equal(analyze(s, ds, m, true, undefined, {})?.be, null);
  assert.equal(analyze(s, [], m, true, undefined, {})?.fixed, null);
  const a = analyze(s, ds, m, true, undefined, {
    "rule/外注工賃": "混合",
    ["part/" + m + "/外注工賃"]: "2",
  })!;
  assert.deepEqual(
    [a.fixed, a.variable, a.contribution, a.pl.op, a.purchases],
    [12, 38, 52, 40, 15],
  );
  const b = analyze(s, ds, m, false, f, { "rule/外注工賃": "一時" })!;
  assert.deepEqual(
    [b.sales, b.fixed, b.variable, b.once, b.pl.op],
    [200, 30, 78, 12, 80],
  );
  assert.equal(JSON.stringify([s, ds, f]), before);
});
test("incomplete allocation and storage denominator", () => {
  const p = {
    売上: "100",
    原価: "40",
    直接変動費: "10",
    直接固定費: "5",
    保管料: "15",
    管理費: "1",
    システム料: "2",
    荷役料: "3",
    その他直接費: "0",
    平均点数: "5",
    契約坪: "2",
  };
  assert.equal(business(p, "", 10).op, null);
  assert.equal(business({ ...p, 配賦率: "50" }, "", 10).op, 40);
  const w = warehouse(p, "");
  assert.deepEqual(
    [w.profit, w.unit, w.density[0][0], w.density[1][0]],
    [39, 3, 2.5, null],
  );
});
test("direct cash only, no card and internal transfer duplication, no duplicate IDs", () => {
  const text =
    "2026-11-01 abc 営業 40\n2026-11-02 c 振替 -60\n2026-11-02 b カード利用 -50\n2026-11-03 e 投資 -5";
  assert.deepEqual(directFlows(text, m, "2026-11-30"), [40, -5, 0]);
  assert.equal(directFlows(text + "\n" + text, m, "2026-11-30"), null);
  assert.equal(directFlows(text, m, "2026-11-01"), null);
});
test("BS bridge needs adjacent statements, no fabricated investing or financing", () => {
  const a: Closing = {
    month: d.month,
    asOf: "2026-10-31",
    assets: [
      ["現金及び預金", 100],
      ["売掛金", 20],
      ["商品", 50],
    ],
    liabilities: [
      ["買掛金", 20],
      ["未払金", 10],
    ],
    equity: [],
    income: 0,
  };
  const c: Closing = {
    ...a,
    month: m,
    asOf: "2026-11-30",
    assets: [
      ["現金及び預金", 115],
      ["売掛金", 25],
      ["商品", 55],
    ],
  };
  assert.equal(cashActual([], c, 25, {}).change, null);
  const v = cashActual([a], c, 25, {});
  assert.equal(v.operating, 15);
  assert.equal(v.unmatched, null);
  assert.equal(
    cashActual([a], c, 25, { "cf/2026-11/投資": "-2", "cf/2026-11/財務": "2" })
      .unmatched,
    0,
  );
});
test("13 week & monthly, includes first outflow before inflow, no pending loan or unapproved purchases", () => {
  const items: Event[] = [
    { date: "2027-01-02", kind: "仕入", value: 110, status: "確定" },
    { date: "2027-01-02", kind: "その他入金", value: 70, status: "推定" },
    { date: "2027-01-03", kind: "借入実行", value: 100, status: "推定" },
    { date: "2027-01-01", kind: "税金", value: 100, status: "確定" },
    { date: "2027-01-04", kind: "仕入", value: 10, status: "試算" },
  ];
  const v = projection("2027-01-01", 100, items, 13);
  assert.deepEqual(
    [v.rows.length, v.low, v.short, v.rows[0].close],
    [13, -10, "2027-01-02", 60],
  );
  const sim = projection("2027-01-01", 100, items, 6, {
    sales: 100,
    rate: 40,
    buy: null,
    lag: 2,
    staff: 10,
    space: 5,
    loan: 120,
    months: 12,
    apr: 12,
  });
  assert.equal(sim.last, "2027-06-30");
  assert.equal(sim.rows[0].close, 343.8);
  assert.equal(sim.rows[1].out, 66.1);
  const bridge = projection(
    "2027-01-01",
    100,
    items,
    3,
    undefined,
    "2027-01-05",
  );
  assert.equal(bridge.rows[0].open, 60);
  assert.equal(bridge.last, "2027-03-31");
});
test("settings namespace and incomplete schedules", () => {
  assert(!validPlan({ ledger: "x" }));
  assert(validPlan({ "rule/販売手数料": "変動" }));
  assert.deepEqual(events({ "event/1/date": "2027-01-01" }), []);
});
