import { buildPL, type Detail } from "./pl";
import { flashView, type Flash } from "./flash";
import type { FinanceSnapshot } from "./model";
import { endOf, type Closing, type Line } from "./closing";
export type Plan = Record<string, string>;
export type N = number | null;
export function validPlan(p: unknown): p is Plan {
  return (
    !!p &&
    typeof p === "object" &&
    !Array.isArray(p) &&
    Object.entries(p).length <= 12000 &&
    Object.entries(p).every(
      ([k, v]) =>
        /^(rule|part|budget|biz|site|cf|event|unit)\/.{1,140}$/u.test(k) &&
        typeof v === "string" &&
        v.length <= (k.startsWith("cf/") && k.endsWith("/明細") ? 60000 : 120),
    )
  );
}
export function num(x?: string): N {
  if (!x?.trim()) return null;
  const n = Number(x);
  return Number.isFinite(n) && Math.abs(n) <= 1e12 ? n : null;
}
export const ratio = (a: N, b: N) =>
  a === null || b === null || b <= 0 ? null : (100 * a) / b;
export const sum = (a: N[]): N =>
  !a.length || a.includes(null) ? null : a.reduce<number>((s, x) => s + x!, 0);
export const diff = (a: N, b: N) => (a === null || b === null ? null : a - b);
export function move(m: string, n: number) {
  const d = new Date(m + "-01T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
}
export const buckets = [
  "人件費",
  "倉庫費用",
  "配送費",
  "販売手数料",
  "広告費",
  "その他経費",
];
export function group(k: string) {
  return /報酬・給与|役員報酬|給料|給与|雑給|福利/.test(k)
    ? 0
    : /運賃|配送|荷造|梱包/.test(k)
      ? 2
      : /販売手数料/.test(k)
        ? 3
        : /広告/.test(k)
          ? 4
          : /保管|ロジ|荷役|倉庫|家賃|入出荷/.test(k)
            ? 1
            : 5;
}
export function initial(k: string) {
  if (
    /速報時点|プラスロジ|外注|カード|未仕訳|振込・出品|初期|リステージ/.test(k)
  )
    return "未分類";

  return /運賃|配送|荷造|梱包|販売手数料|入出荷|出品代行/.test(k)
    ? "変動"
    : "固定";
}
export function threshold(sales: N, fixed: N, rate: N) {
  const be =
    rate !== null && rate > 0 && rate <= 100 && fixed !== null && fixed >= 0
      ? Math.ceil((fixed * 100) / rate)
      : null;
  const gap = diff(sales, be);
  return { be, gap, safety: ratio(gap, sales) };
}
export function analyze(
  s: FinanceSnapshot,
  ds: Detail[],
  m: string,
  single: boolean,
  f: Flash | undefined,
  p: Plan,
) {
  const pl = buildPL(s, ds, m, single, f);
  if (!pl) return null;
  const entries: { month: string; name: string; value: number }[] = [];
  const members =
    s.ledger?.months.filter(
      (x) => x.month >= pl.start.slice(0, 7) && x.month <= m,
    ) ?? [];
  let purchases: N = pl.full ? 0 : null;
  for (const x of members) {
    const d = pl.full ? ds.find((y) => y.month === x.month) : undefined;
    const add = (name: string, value: number) =>
      entries.push({ name, value, month: x.month });
    const posted = (n: number) => {
      if (d && x.operatingExpenses === n)
        Object.entries(d.expenses).forEach(([k, v]) => add(k, v));
      else add("明細未取得", n);
    };
    if (pl.flash && f && m === x.month) {
      for (const [name, v] of flashView(f).items)
        if (name === "MF計上済み販管費") {
          if (d && x.operatingExpenses === v) posted(v);
          else add("速報時点の計上済み販管費（合計）", v);
        } else add(name, v);
    } else posted(x.operatingExpenses);
    if (d && purchases !== null) purchases += d.purchases - d.discount;
  }
  const complete =
    !!entries.length &&
    entries.reduce((a, b) => a + b.value, 0) === pl.expenses;
  let fixed = 0,
    variable = pl.cost,
    once = 0,
    pending = 0;
  const groups = buckets.map(() => 0);
  const present = buckets.map(() => new Set<string>());
  const lines = entries.map((e) => {
    const k = e.name,
      mode = k === "明細未取得" ? "未分類" : p["rule/" + k] || initial(k);
    const part = num(p["part/" + e.month + "/" + k]);
    const i = buckets.indexOf(p["rule/group/" + k]);
    const index = i < 0 ? group(k) : i;
    groups[index] += e.value;
    if (k !== "明細未取得") present[index].add(e.month);
    const extra = num(p["part/once/" + e.month + "/" + k]) ?? 0;
    if (mode === "固定") fixed += e.value;
    else if (mode === "変動") variable += e.value;
    else if (mode === "一時") once += e.value;
    else if (
      mode === "混合" &&
      part !== null &&
      part >= 0 &&
      extra >= 0 &&
      part + extra <= e.value
    ) {
      fixed += part;
      variable += e.value - part - extra;
      once += extra;
    } else pending += Math.abs(e.value);
    return { ...e, mode };
  });
  const ready = complete && !pending;
  const sales = pl.revenue,
    contribution = ready ? sales - variable : null,
    rate = ratio(contribution, sales);
  return {
    m,
    pl,
    sales,
    purchases,
    lines,
    complete,
    pending,
    groups: groups.map((x, i) =>
      complete && present[i].size === members.length ? x : null,
    ),
    fixed: ready ? fixed : null,
    variable: ready ? variable : null,
    once: complete ? once : null,
    contribution,
    rate,
    fixedRate: ratio(ready ? fixed : null, sales),
    variableRate: ratio(ready ? variable : null, sales),
    expenseRate: ratio(pl.expenses, sales),
    ...threshold(sales, ready ? fixed : null, rate),
  };
}
export type Result = NonNullable<ReturnType<typeof analyze>>;
export function business(p: Plan, prefix: string, common: N) {
  const get = (k: string) => num(p[prefix + k]);
  const sales = get("売上"),
    cost = get("原価"),
    gross = diff(sales, cost);
  const before = diff(gross, sum([get("直接変動費"), get("直接固定費")]));
  const pct = get("配賦率"),
    allocated =
      pct === null || pct < 0 || pct > 100 || common === null
        ? null
        : Math.round((common * pct) / 100);
  const op = diff(before, allocated);
  return {
    sales,
    cost,
    gross,
    margin: ratio(gross, sales),
    before,
    allocated,
    op,
    rate: ratio(op, sales),
  };
}
export function warehouse(p: Plan, prefix: string) {
  const g = (k: string) => num(p[prefix + k]);
  const direct = sum(
    ["保管料", "管理費", "システム料", "荷役料", "その他直接費"].map(g),
  );
  const sales = g("売上"),
    gross = diff(sales, g("原価")),
    qty = g("平均点数");
  const per = (a: N, b: N) =>
    a === null || b === null || b <= 0 ? null : a / b;
  const density = ["契約坪", "実測坪"].map((k) =>
    [qty, sales, gross].map((x) => per(x, g(k))),
  );
  return {
    sales,
    gross,
    direct,
    density,
    unit: per(g("保管料"), qty),
    profit: diff(gross, direct),
  };
}
function find(lines: Line[], name: string): N {
  for (const [k, v, children] of lines) {
    if (k === name) return v;
    if (children) {
      const n = find(children, name);
      if (n !== null) return n;
    }
  }
  return null;
}
// Paste only reviewed movements, not a bank export with account details.
export function directFlows(text: string, month: string, until: string) {
  const seen = new Set<string>();
  const totals = [0, 0, 0];
  for (const row of text.trim().split(/\r?\n/)) {
    const cells = row.trim().split(/[\t ]+/);
    const [date, id, kind, value] = cells;
    const i = ["営業", "投資", "財務", "振替", "カード利用"].indexOf(kind);
    const n = num(value);
    if (
      cells.length !== 4 ||
      !id ||
      seen.has(id) ||
      i < 0 ||
      n === null ||
      !Number.isSafeInteger(n) ||
      !/^20\d\d-\d\d-\d\d$/.test(date) ||
      date < month + "-01" ||
      date > until
    )
      return null;
    seen.add(id);
    if (i < 3) totals[i] += n;
  }
  return totals;
}
export function cashActual(all: Closing[], c: Closing, net: N, p: Plan) {
  const prev = all.find(
    (x) => x.month === move(c.month, -1) && x.asOf === endOf(x.month),
  );
  const open = prev ? find(prev.assets, "現金及び預金") : null,
    close = find(c.assets, "現金及び預金");
  const change = diff(close, open);
  const delta = (name: string, liab = false) => {
    const key = liab ? "liabilities" : "assets";
    return prev ? diff(find(c[key], name), find(prev[key], name)) : null;
  };
  const g = (k: string) => num(p["cf/" + c.month + "/" + k]);
  const key = "cf/" + c.month + "/";
  const raw = p[key + "明細"];
  const parsed =
    raw && p[key + "全件"] === "全件確認済み"
      ? directFlows(raw, c.month, c.asOf)
      : null;
  const direct = parsed?.[0] ?? g("営業"),
    invest = parsed?.[1] ?? g("投資"),
    finance = parsed?.[2] ?? g("財務");
  const approx = sum([
    net,
    diff(0, delta("売掛金")),
    diff(0, delta("商品")),
    delta("買掛金", true),
    delta("未払金", true),
    g("非資金等") ?? 0,
  ]);
  const operating = direct ?? approx;
  return {
    m: c.month,
    open,
    close,
    change,
    operating,
    invest,
    finance,
    estimated: direct === null,
    fromRows: !!parsed,
    unmatched: diff(change, sum([operating, invest, finance])),
    residual:
      change === null
        ? null
        : change - (operating ?? 0) - (invest ?? 0) - (finance ?? 0),
  };
}
export const eventKinds = [
  "売掛金・EC回収",
  "その他入金",
  "借入実行",
  "仕入",
  "買掛金・カード",
  "人件費",
  "家賃",
  "税金",
  "借入元本",
  "利息",
  "設備投資",
  "その他支出",
];
export type Event = {
  date: string;
  kind: string;
  value: number;
  status: string;
};
export function events(p: Plan) {
  return Object.keys(p)
    .filter((k) => k.startsWith("event/") && k.endsWith("/date"))
    .map((k) => {
      const pre = k.slice(0, -4);
      return {
        date: p[k],
        kind: p[pre + "kind"],
        value: num(p[pre + "value"]),
        status: p[pre + "status"],
      };
    })
    .filter(
      (e): e is Event =>
        /^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(e.date) &&
        e.date <= endOf(e.date.slice(0, 7)) &&
        e.value !== null &&
        e.value >= 0 &&
        eventKinds.includes(e.kind) &&
        ["確定", "推定", "試算"].includes(e.status),
    );
}
export function day(d: string, n: number) {
  return new Date(Date.parse(d + "T00:00:00Z") + 86400000 * n)
    .toISOString()
    .slice(0, 10);
}
export type Assumptions = {
  sales: number;
  rate: number;
  buy: N;
  lag: number;
  staff: number;
  space: number;
  loan: number;
  months: number;
  apr: number;
};
export function projection(
  base: string,
  balance: number,
  items: Event[],
  period: number,
  sim?: Assumptions,
  asOf = base,
) {
  const week = period === 13,
    first = day(asOf, 1),
    last = week ? day(asOf, 91) : endOf(move(first.slice(0, 7), period - 1));
  const flows = items.filter(
    (x) =>
      x.date > base &&
      x.date <= last &&
      (sim ||
        (x.status !== "試算" &&
          (x.kind !== "借入実行" || x.status === "確定"))),
  );
  const add = (date: string, value: number, kind: string) => {
    if (value)
      flows.push({
        date,
        value: Math.abs(value),
        kind:
          value < 0
            ? eventKinds.indexOf(kind) < 3
              ? "その他支出"
              : "その他入金"
            : kind,
        status: "試算",
      });
  };
  if (sim) {
    add(first, sim.loan, "借入実行");
    for (let i = 0; i < 7; i++) {
      const date = endOf(move(first.slice(0, 7), i));
      add(date, sim.sales, "売掛金・EC回収");
      add(day(date, sim.lag), sim.buy ?? (sim.sales * sim.rate) / 100, "仕入");
      add(date, sim.staff + sim.space, "人件費");
      if (i < sim.months && sim.loan > 0)
        add(
          date,
          sim.loan / sim.months +
            ((sim.loan - (i * sim.loan) / sim.months) * sim.apr) / 1200,
          "借入元本",
        );
    }
  }
  for (const x of flows.filter((t) => t.date < first)) {
    balance += eventKinds.indexOf(x.kind) < 3 ? x.value : -x.value;
  }
  let low = balance,
    when = asOf,
    short = balance < 0 ? asOf : "";
  const rows = [];
  for (let i = 0; i < period; i++) {
    const from = week
      ? day(first, 7 * i)
      : i
        ? move(first.slice(0, 7), i) + "-01"
        : first;
    const to = week ? day(from, 6) : endOf(from.slice(0, 7));
    const open = balance;
    let certainIn = 0,
      certainOut = 0;
    let incoming = 0,
      out = 0,
      count = 0;
    for (const x of flows
      .filter((e) => e.date >= from && e.date <= to)
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          eventKinds.indexOf(b.kind) - eventKinds.indexOf(a.kind),
      )) {
      count++;
      if (eventKinds.indexOf(x.kind) < 3) {
        balance += x.value;
        incoming += x.value;
        if (x.status === "確定") certainIn += x.value;
      } else {
        balance -= x.value;
        out += x.value;
        if (x.status === "確定") certainOut += x.value;
      }
      if (balance < low) {
        low = balance;
        when = x.date;
      }
      if (!short && balance < 0) short = x.date;
    }
    rows.push({
      from,
      to,
      open,
      incoming,
      out,
      certainIn,
      certainOut,
      close: balance,
      count,
    });
  }
  return { rows, low, when, short, last };
}
