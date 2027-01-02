"use client";
import { useState } from "react";
import type { FinanceSnapshot } from "@/lib/finance/model";
import type { Detail } from "@/lib/finance/pl";
import type { Flash } from "@/lib/finance/flash";
import {
  analyze,
  buckets,
  diff,
  group,
  initial,
  move,
  num,
  threshold,
  type N,
  type Result,
} from "@/lib/finance/decision";
import {
  Cards,
  Chart,
  Field,
  Fold,
  Save,
  Table,
  fmt,
  grid,
  input,
  note,
  usePlan,
} from "./PlanUI";
import { Budgets, Segments } from "./Segments";
function rates(x: Result) {
  return [x.fixedRate, x.variableRate, x.expenseRate, x.rate];
}
function amounts(x: Result) {
  return [x.fixed, x.variable, x.contribution, x.pl.op, x.once, ...x.groups];
}
const detail = [
  "固定費",
  "変動費（原価込）",
  "限界利益",
  "営業利益",
  "一時費用",
  ...buckets,
];
function delta(v: N, u: N) {
  const d = diff(v, u);
  return d === null
    ? "未取得"
    : fmt(d) + " / " + (u ? fmt((100 * d) / Math.abs(u), true) : "算出不可");
}
function Simulation({ base }: { base: Result }) {
  const [a, set] = useState<Record<string, string>>({});
  const fields = [
    "月額家賃の増減",
    "月額人件費の増減",
    "その他月額増減",
    "想定限界利益率（%）",
    "目標月間営業利益",
    "基準月額固定費",
  ];
  const read = (i: number) =>
    num(a[i]) ?? (i === 3 ? base.rate : i === 5 ? base.fixed : 0);
  const fixed =
    read(5) === null ? null : read(5)! + read(0)! + read(1)! + read(2)!;
  const rate = read(3);
  const show = (v: N) => (v === null ? "算出不可" : fmt(v) + "円");
  return (
    <Fold title="投資シミュレーション ｜ 採用・倉庫・設備">
      <p className={note}>
        選択月の単月を基準に、一時費用を除いた月額で比較。空欄は表示中の初期値を使用。試算は保存されません。
      </p>
      <div className={grid}>
        {fields.map((k, i) => (
          <label key={k} className={note}>
            {k}
            <input
              className={input}
              type="number"
              value={a[i] ?? ""}
              placeholder={
                i === 3 ? fmt(base.rate, true) : i === 5 ? fmt(base.fixed) : "0"
              }
              onChange={(e) => set({ ...a, [i]: e.target.value })}
            />
          </label>
        ))}
      </div>
      <Cards
        items={[
          ["変更後の分岐点", show(threshold(null, fixed, rate).be)],
          ["変更前", show(base.be)],
          ["変更後の固定費", show(fixed)],
          [
            "目標に必要な月商",
            show(
              fixed === null || fixed < 0
                ? null
                : threshold(null, fixed + read(4)!, rate).be,
            ),
          ],
        ]}
      />
    </Fold>
  );
}
function PlanStatus() {
  const { message, ready, dirty } = usePlan();
  return !ready || dirty ? (
    <p className="text-xs text-amber-800">
      {dirty ? "未保存の分析設定を反映中" : message}
    </p>
  ) : null;
}
export function ProfitPanel({
  s,
  ds,
  m,
  single,
  f,
}: {
  s: FinanceSnapshot;
  ds: Detail[];
  m: string;
  single: boolean;
  f?: Flash;
}) {
  const { p } = usePlan();
  const x = analyze(s, ds, m, single, f, p);
  const history = (s.ledger?.months ?? [])
    .filter((t) => t.month <= m)
    .map((t) => analyze(s, ds, t.month, true, f, p))
    .filter((v): v is Result => !!v)
    .sort((a, b) => a.m.localeCompare(b.m));
  if (!x) return null;
  const current = history.find((t) => t.m === m);
  const lines = history.flatMap((t) => t.lines);
  const names = [...new Set(lines.map((e) => e.name))].filter(
    (k) => k !== "明細未取得",
  );
  const status = x.pl.flash
    ? "速報予測"
    : x.pl.confirmed
      ? "確定決算"
      : "MF帳簿・入力途中を含む";
  const show = (v: N, pct = false) => (v == null ? "算出不可" : fmt(v, pct));
  const rateLabels = ["固定費率", "変動費率", "販管費率", "限界利益率"];
  return (
    <section className="min-w-0 space-y-3 border-t pt-5">
      <h3 className="font-bold">限界利益と損益分岐点</h3>
      <PlanStatus />
      <p className={note}>
        {x.pl.start} 〜 {x.pl.end} · {status} · 円 · 一時費用を除く通常の採算
      </p>
      {!x.complete || x.pending > 0 ? (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          {x.complete
            ? "未分類 " +
              fmt(x.pending) +
              "円。下の費用区分で固定・変動の内訳を設定してください。"
            : "照合済みの科目明細が不足しています。費用区分に依存する指標は保留です。"}
        </p>
      ) : null}
      <Cards
        items={[
          ["損益分岐点売上高", show(x.be)],
          ["売上 − 分岐点", show(x.gap)],
          ["安全余裕率", show(x.safety, true)],
          ["限界利益率", show(x.rate, true)],
          ["売上高", fmt(x.sales)],
          ["変動費", show(x.variable)],
          ["限界利益", show(x.contribution)],
          ["固定費", show(x.fixed)],
        ]}
      />
      <Fold title="費用区分を設定 ｜ 科目別・契約別">
        <p className={note}>
          区分と内訳は全月共通の管理用設定です。混合は月別の固定分と一時費用（空欄なら一時費用なし）を入力し、残りを変動費にします。保証金などBS計上分は対象外。初期費用はPLで費用計上された範囲のみ一時費用に指定します。標準分類は仮分類です。速報作成後に帳簿と差が生じた場合、作成当時の計上済み合計を別科目として扱います。
        </p>
        {names
          .sort(
            (a, b) =>
              Number(initial(b) === "未分類") - Number(initial(a) === "未分類"),
          )
          .map((k) => (
            <div
              key={k}
              className="grid grid-cols-2 items-center gap-2 border-b pb-2 sm:grid-cols-3"
            >
              <span className="col-span-2 text-sm font-semibold sm:col-span-1">
                {k}
                <small className="block font-normal text-slate-500">
                  {x.lines.some((e) => e.name === k)
                    ? fmt(
                        x.lines
                          .filter((e) => e.name === k)
                          .reduce((n, e) => n + e.value, 0),
                      ) + "円"
                    : "対象期間外"}
                </small>
              </span>
              <Field
                id={"rule/" + k}
                label="費用区分"
                options={["未分類", "固定", "変動", "混合", "一時"]}
                fallback={initial(k)}
              />
              <Field
                id={"rule/group/" + k}
                label="内訳"
                options={buckets}
                fallback={buckets[group(k)]}
              />
              {p["rule/" + k] === "混合" &&
                lines
                  .filter((e) => e.name === k && e.value !== 0)
                  .map((e) => (
                    <div
                      key={e.month}
                      className="col-span-2 grid grid-cols-2 gap-2 sm:col-span-3"
                    >
                      <Field
                        label={e.month + " 固定分 / " + fmt(e.value) + "円"}
                        id={"part/" + e.month + "/" + k}
                        min={0}
                      />
                      <Field
                        id={"part/once/" + e.month + "/" + k}
                        label="うち一時費用（固定分と別）"
                        min={0}
                      />
                      {(num(p["part/" + e.month + "/" + k]) ?? 0) +
                        (num(p["part/once/" + e.month + "/" + k]) ?? 0) >
                        e.value && (
                        <span role="alert" className="text-xs text-red-700">
                          内訳が科目合計を超えています
                        </span>
                      )}
                    </div>
                  ))}
            </div>
          ))}
        <Save />
      </Fold>
      {current && <Simulation key={m + status} base={current} />}
      <Fold title="固定費・変動費と利益の月別推移">
        <Chart
          labels={detail.slice(0, 4)}
          rows={history.map((t) => [t.m, ...amounts(t).slice(0, 4)])}
        />
        <Chart
          pct
          labels={rateLabels}
          rows={history.map((t) => [t.m, ...rates(t)])}
        />
        <p className={note}>
          下段の費目は販管費の内訳。前月・前年の差は単月の増減額と増減率です。
        </p>
        <Table
          labels={["単月", ...detail, ...rateLabels]}
          rows={history.map((t) => [
            t.m + (t.pl.flash ? " 速報" : t.pl.partial ? " 途中" : ""),
            ...amounts(t).map((n) => fmt(n)),
            ...rates(t).map((n) => fmt(n, true)),
          ])}
        />
        {history
          .slice()
          .reverse()
          .map((t) => (
            <Fold key={t.m} title={t.m + " の費用比較"}>
              <Table
                labels={["項目", "当月", "前月差 / 比", "前年同月差 / 比"]}
                rows={detail.map((k, i) => {
                  const v = amounts(t)[i];
                  return [
                    k,
                    fmt(v),
                    ...[1, 12].map((n) => {
                      const u = history.find((r) => r.m === move(t.m, -n));
                      return delta(v, u ? amounts(u)[i] : null);
                    }),
                  ];
                })}
              />
            </Fold>
          ))}
      </Fold>
      <Budgets key={x.pl.start + m} x={x} history={history} />
      <Segments x={x} history={history} />
      <Fold title="計算式・出典・更新日">
        <p className={note}>
          MF帳簿 {s.ledger?.asOf} · {s.ledger?.source}{" "}
          {x.pl.flash ? " / 保存済み月末速報 " + f?.asOf : ""}
          。円、帳簿と同じ税区分。限界利益＝売上−売上原価−変動販管費。限界利益率・各費用率は売上に対する割合。分岐点＝固定費÷限界利益率（円未満切上げ）。安全余裕率＝売上と分岐点の差÷売上。限界利益−固定費−一時費用＝営業利益。混在する科目は管理用の内訳で補完してください。
        </p>
      </Fold>
    </section>
  );
}
