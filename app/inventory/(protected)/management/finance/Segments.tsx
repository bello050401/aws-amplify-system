"use client";
import { useEffect, useState } from "react";
import { calculateGoals } from "@/lib/inventory/monthlyGoals";
import {
  business,
  warehouse,
  ratio,
  sum,
  diff,
  num,
  move,
  type N,
  type Result,
  type Plan,
} from "@/lib/finance/decision";
import {
  Field,
  Table,
  Fold,
  Save,
  fmt,
  grid,
  note,
  usePlan,
  input,
} from "./PlanUI";
const labels = [
  "売上",
  "売上原価",
  "原価率",
  "粗利益",
  "固定費",
  "変動費（原価込）",
  "営業利益",
  "仕入額",
];
type Goals = Record<string, { sales: N; costRate: N } | null>;
function values(p: Plan, m: string, g: Goals) {
  const get = (i: number) => num(p["budget/" + m + "/" + i]);
  const sales = g[m]?.sales ?? get(0),
    rate = g[m]?.costRate ?? get(2);
  const cost =
    get(1) ??
    (sales !== null && rate !== null ? Math.round((sales * rate) / 100) : null);
  const fixed = get(4),
    variable = get(5);
  return [
    sales,
    cost,
    rate ?? ratio(cost, sales),
    get(3) ?? diff(sales, cost),
    fixed,
    variable,
    get(6) ?? diff(sales, sum([fixed, variable])),
    get(7),
  ];
}
function range(x: Result) {
  const months = [x.pl.start.slice(0, 7)];
  while (months.at(-1)! < x.m && months.length < 12)
    months.push(move(months.at(-1)!, 1));
  return months;
}
function basis(x: Result) {
  return x.pl.flash
    ? "速報予測"
    : x.pl.confirmed
      ? "確定決算"
      : "MF帳簿（入力途中を含む）";
}
export function Budgets({ x }: { x: Result; history: Result[] }) {
  const { p } = usePlan();
  const [g, set] = useState<Goals>({}),
    [m, pick] = useState(x.m);
  const months = range(x);
  const keys = [...new Set([...months, m])].join(",");
  useEffect(() => {
    let live = true;
    for (const k of keys.split(","))
      void fetch("/api/mobile/sales/goals?month=" + k, { cache: "no-store" })
        .then(async (r) => {
          if (!r.ok) throw Error();
          const v = await r.json();
          const a = v.goals
            ? calculateGoals(v.goals).values
            : { sales: null, costRate: null };
          if (live) set((old) => ({ ...old, [k]: a }));
        })
        .catch(() => {
          if (live) set((old) => ({ ...old, [k]: null }));
        });
    return () => {
      live = false;
    };
  }, [keys]);
  const current = values(p, m, g),
    series = months.map((k) => values(p, k, g));
  const actual = [
    x.sales,
    x.pl.cost,
    ratio(x.pl.cost, x.sales),
    x.pl.gross,
    x.fixed,
    x.variable,
    x.pl.op,
    x.purchases,
  ];
  const target = labels.map((_, i) => sum(series.map((a) => a[i])));
  if (months.length > 1) target[2] = ratio(target[1], target[0]);
  const unknown = months.some((k) => !g[k]);
  return (
    <Fold title="月次予算と実績">
      <p className={note}>
        {x.pl.start} 〜 {x.pl.end} · {basis(x)}
        。売上と原価率は既存の月別目標を優先。原価は売上×原価率、粗利益は売上−原価、営業利益は売上−変動費−固定費で補完。累計原価率は合計から算出。仕入額は帳簿の純仕入額です。
      </p>
      <Table
        labels={["指標", "予算", basis(x), "差額", "達成率"]}
        rows={labels.map((k, i) => {
          const a = actual[i],
            b = target[i],
            v = diff(a, b);
          return [
            k,
            unknown ? "未取得" : b === null ? "未設定" : fmt(b, i === 2),
            fmt(a, i === 2),
            unknown || v === null
              ? "—"
              : i === 2
                ? v.toFixed(1) + "pt"
                : fmt(v),
            unknown || !b || a === null ? "—" : fmt((a / b) * 100, true),
          ];
        })}
      />
      <label className={note}>
        設定月
        <input
          type="month"
          className={input}
          value={m}
          onChange={(e) => {
            if (/^20\d\d-\d\d$/.test(e.target.value)) pick(e.target.value);
          }}
        />
      </label>
      {!g[m] ? (
        <p>既存目標を{g[m] === null ? "取得できませんでした" : "確認中…"}</p>
      ) : (
        <div className={grid}>
          {labels.map((k, i) =>
            (i === 0 && g[m]?.sales != null) ||
            (i === 2 && g[m]?.costRate != null) ? (
              <div key={k} className={note}>
                {k} · 既存目標
                <p className="font-bold">{fmt(current[i], i === 2)}</p>
              </div>
            ) : (
              <Field
                key={k}
                id={"budget/" + m + "/" + i}
                label={
                  k +
                  (i === 2 ? " %" : "") +
                  (current[i] !== null ? " · " + fmt(current[i], i === 2) : "")
                }
              />
            ),
          )}
        </div>
      )}
      <Save />
    </Fold>
  );
}
const places = ["所沢事務所", "イエローテイル", "プラスロジ", "その他拠点"];
const types = ["家具", "PC"];
const siteFields = [
  "保管料",
  "管理費",
  "システム料",
  "荷役料",
  "その他直接費",
  "平均在庫原価",
  "平均点数",
  "販売点数",
  "出荷点数",
  "売上",
  "原価",
  "契約坪",
  "実測坪",
];
const bizFields = ["売上", "原価", "直接変動費", "直接固定費", "配賦率"];
function combined(
  p: Plan,
  months: string[],
  scope: string,
  fields: string[],
  average: string[] = [],
) {
  const data: Plan = {};
  for (const k of fields) {
    const total = sum(months.map((m) => num(p[scope + "/" + m + "/" + k])));
    if (total !== null)
      data[k] = String(total / (average.includes(k) ? months.length : 1));
  }
  return data;
}
export function Segments({ x }: { x: Result; history: Result[] }) {
  const { p } = usePlan(),
    months = range(x);
  const [chosen, select] = useState(x.m);
  const m = months.includes(chosen) ? chosen : x.m;
  const pre = "biz/" + m + "/";
  const results = months.map((t) => {
    const k = "biz/" + t + "/",
      common = num(p[k + "共通費"]);
    const parts = types.map((b) => business(p, k + b + "/", common));
    const rates = types.map((b) => num(p[k + b + "/配賦率"]));
    const bad =
      rates.some((r) => r !== null && (r < 0 || r > 100)) ||
      rates.reduce<number>((s, r) => s + (r ?? 0), 0) > 100;
    const evidence = !!p[k + "基準"]?.trim();
    const amounts = parts.map((b) => (evidence && !bad ? b.allocated : null));
    return {
      parts,
      common,
      bad,
      evidence,
      amounts,
      rest: bad
        ? null
        : diff(
            common,
            amounts.reduce<number>((s, n) => s + (n ?? 0), 0),
          ),
    };
  });
  const selectMonth = (
    <label className={note}>
      内訳入力月
      <select
        className={input}
        value={m}
        onChange={(e) => select(e.target.value)}
      >
        {months.map((k) => (
          <option key={k}>{k}</option>
        ))}
      </select>
    </label>
  );
  const biz = types.map((b, i) => {
    const direct = results.map((r) => r.parts[i]);
    const sales = sum(direct.map((t) => t.sales)),
      cost = sum(direct.map((t) => t.cost)),
      gross = diff(sales, cost),
      before = sum(direct.map((t) => t.before)),
      allocation = sum(results.map((r) => r.amounts[i])),
      op = diff(before, allocation);
    return {
      sales,
      cost,
      gross,
      before,
      allocation,
      op,
      variable: sum(
        months.map((t) => num(p["biz/" + t + "/" + b + "/直接変動費"])),
      ),
      fixed: sum(
        months.map((t) => num(p["biz/" + t + "/" + b + "/直接固定費"])),
      ),
    };
  });
  const sites = places.map((k) => {
    const data = combined(p, months, "site/" + k, siteFields, [
      "平均点数",
      "平均在庫原価",
      "契約坪",
      "実測坪",
    ]);
    return { data, ...warehouse(data, "") };
  });
  const caption = (
    <p className={note}>
      {x.pl.start} 〜 {x.pl.end} · {basis(x)}
      との照合用。月別の手入力は速報・帳簿共通。全社PLへ加算しません。全月の入力が揃っていない項目は未取得です。
    </p>
  );
  function remaining(rows: { sales: N; gross: N }[]) {
    const amount = rows.reduce((s, r) => s + (r.sales ?? 0), 0),
      gross = rows.reduce((s, r) => s + (r.gross ?? 0), 0);
    return (
      <p className={note}>
        全社から確認済み分を引いた未配賦・照合差　売上 {fmt(x.sales - amount)}円
        ／ 粗利 {fmt(x.pl.gross - gross)}
        円。マイナスは重複や基準差を確認してください。
      </p>
    );
  }
  return (
    <>
      <Fold title="事業別の採算 ｜ 家具・PC">
        {caption}
        <Table
          labels={[
            "事業",
            "売上",
            "原価",
            "粗利益",
            "粗利率",
            "直接変動費",
            "直接固定費",
            "配賦前",
            "共通費配賦",
            "営業利益",
            "営業利益率",
          ]}
          rows={biz.map((b, i) => [
            types[i],
            fmt(b.sales),
            fmt(b.cost),
            fmt(b.gross),
            fmt(ratio(b.gross, b.sales), true),
            fmt(b.variable),
            fmt(b.fixed),
            fmt(b.before),
            fmt(b.allocation),
            fmt(b.op),
            fmt(ratio(b.op, b.sales), true),
          ])}
        />
        {remaining(biz)}
        <p className={note}>
          未配賦共通費 {fmt(sum(results.map((r) => r.rest)))} ／
          粗利−直接費＝配賦前利益。配賦前利益−共通費×配賦率＝営業利益。基準と割合の両方がある月に限り適用。
          {results.some((r) => r.bad) &&
            "配賦率は合計100％以内にしてください。"}
        </p>
        {selectMonth}
        <div className={grid}>
          <Field id={pre + "共通費"} label="共通費総額" />
          <Field
            id={pre + "基準"}
            label="配賦の根拠（例：作業時間）"
            type="text"
          />
        </div>
        {types.map((k) => (
          <div key={k}>
            <h5 className="text-sm font-bold">{k}</h5>
            <div className={grid}>
              {bizFields.map((a) => (
                <Field
                  key={a}
                  id={pre + k + "/" + a}
                  label={a + (a === "配賦率" ? " %" : "")}
                />
              ))}
            </div>
          </div>
        ))}
        <Save />
      </Fold>
      <Fold title="倉庫別の採算 ｜ 保管効率と貢献利益">
        {caption}
        <p className={note}>
          販売・出荷時点で拠点が確認できる明細だけを入力。現在地から遡及しません。直接費は保管・管理・システム・荷役・その他の合計。粗利−直接費＝貢献利益。累計の平均値・坪数は月平均。保管単価は期間保管料÷延べ平均点数。
        </p>
        <Table
          labels={[
            "拠点",
            "売上",
            "粗利",
            "直接費",
            "貢献利益",
            "平均在庫原価",
            "平均点数",
            "販売",
            "出荷",
            "保管円/点月",
          ]}
          rows={sites.map((v, i) => [
            places[i],
            fmt(v.sales),
            fmt(v.gross),
            fmt(v.direct),
            fmt(v.profit),
            ...siteFields.slice(5, 9).map((k) => fmt(num(v.data[k]))),
            fmt(v.unit === null ? null : v.unit / months.length),
          ])}
        />
        {remaining(sites)}
        <Table
          labels={["拠点・面積", "坪", "点/坪", "円売上/坪", "円粗利/坪"]}
          rows={sites.flatMap((v, i) =>
            v.density.map((a, j) => [
              places[i] + " " + ["契約", "実測"][j],
              v.data[siteFields[11 + j]] ?? "未取得",
              ...a.map((n) =>
                n === null
                  ? "未取得"
                  : n.toLocaleString("ja-JP", { maximumFractionDigits: 2 }),
              ),
            ]),
          )}
        />
        {selectMonth}
        {places.map((k) => (
          <Fold key={k} title={k + " の月次明細"}>
            <div className={grid}>
              {siteFields.map((a) => (
                <Field key={a} id={"site/" + k + "/" + m + "/" + a} label={a} />
              ))}
            </div>
          </Fold>
        ))}
        <Save />
      </Fold>
    </>
  );
}
