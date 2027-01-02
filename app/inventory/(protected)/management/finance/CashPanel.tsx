"use client";
import { useState } from "react";
import { bankTotal, type FinanceSnapshot } from "@/lib/finance/model";
import type { Closing } from "@/lib/finance/closing";
import {
  cashActual,
  directFlows,
  events,
  eventKinds,
  num,
  projection,
  diff,
  type Plan,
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
  btn,
} from "./PlanUI";
const fields = [
  "月商増減（入金）",
  "原価率 %",
  "仕入増減（任意）",
  "仕入支払猶予日数",
  "人件費増減／月",
  "増床費増減／月",
  "新規借入額",
  "返済月数",
  "年利 %",
];
function Future({ s, warning }: { s: FinanceSnapshot; warning?: string }) {
  const { p, patch, ready, busy } = usePlan();
  const [period, choose] = useState(13),
    [a, set] = useState<Plan>({});
  const raw = s.source.syncedAt ?? s.source.observedAt;
  const date = new Date(raw).toLocaleDateString("sv-SE", {
    timeZone: "Asia/Tokyo",
  });
  const balance = bankTotal(s);
  const start = s.asOf > date ? s.asOf : date;
  const ids = [
    ...new Set(
      Object.keys(p)
        .filter((k) => k.startsWith("event/") && p[k])
        .map((k) => k.split("/")[1]),
    ),
  ].sort();
  const list = events(p);
  const read = (i: number) => num(a[i]) ?? 0;
  const floor = num(p["unit/reserve"]);
  const base = projection(date, balance, list, period, undefined, start);
  const valid =
    read(1) >= 0 &&
    read(1) <= 100 &&
    Number.isInteger(read(3)) &&
    read(3) >= 0 &&
    read(3) <= 3650 &&
    read(6) >= 0 &&
    read(8) >= 0 &&
    (!read(6) || (read(7) > 0 && Number.isInteger(read(7)))) &&
    (!read(0) || num(a[1]) !== null || num(a[2]) !== null);
  const sim = projection(
    date,
    balance,
    list,
    period,
    {
      sales: read(0),
      rate: read(1),
      buy: num(a[2]),
      lag: valid ? read(3) : 0,
      staff: read(4),
      space: read(5),
      loan: read(6),
      months: valid ? read(7) : 0,
      apr: read(8),
    },
    start,
  );
  const active = base.rows.some((r) => r.count);
  const compare =
    valid &&
    (Object.values(a).some((v) => num(v) !== null) ||
      list.some(
        (x) =>
          x.date > date &&
          x.date <= base.last &&
          (x.status === "試算" ||
            (x.kind === "借入実行" && x.status !== "確定")),
      ));
  const incomplete = ids.length - list.length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-bold">資金繰り予測</h4>
        <select
          aria-label="予測期間"
          className="min-h-11 rounded-lg border p-2 text-base sm:text-sm"
          value={period}
          onChange={(e) => choose(+e.target.value)}
        >
          {[13, 3, 4, 5, 6].map((n) => (
            <option key={n} value={n}>
              {n === 13 ? "13週間" : n + "か月"}
            </option>
          ))}
        </select>
      </div>
      <p className={note}>
        法人預金 {fmt(balance)}円 ·{" "}
        {new Date(raw).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })} JST
        取得分から {base.last}{" "}
        まで。過去のBS選択にかかわらず銀行実残高から起算。{warning}
      </p>
      <p className="rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-900">
        {active
          ? "登録済みの予定のみを反映。空白期間は残高を仮に繰り越します。"
          : "対象期間の基本予定は未取得です。支払能力は判定できません。"}{" "}
        銀行明細・請求の自動連携なし。取得後に決済した分も次の残高更新までは残してください。
        {incomplete > 0 && " 未入力 " + incomplete + "件は除外。"}
      </p>
      <p className={note}>
        予測開始 {base.rows[0].from} · 開始残高 {fmt(base.rows[0].open)}
        円。取得日から起点までの未登録の入出金は含みません。
      </p>
      <Fold title="入出金予定を登録・確認">
        <p className={note}>
          残高取得後から会計基準日までの登録済み予定を期首に加減し、翌日から集計。旧個人口座への送金分は法人側のみ、カードは引落のみ登録。法人間の口座振替・重複請求は除外してください。未承認の仕入れは「試算」を選択。借入は確定分だけ基本予定に含めます。
        </p>
        <Field id="unit/reserve" label="最低限確保する残高（円）" min={0} />
        {ids.map((id) => {
          const k = "event/" + id + "/";
          return (
            <div key={id} className="space-y-2 border-b pb-3">
              <div className={grid}>
                <Field id={k + "date"} label="入出金日" type="date" />
                <Field id={k + "kind"} label="項目" options={eventKinds} />
                <Field id={k + "value"} label="金額（円）" min={0} />
                <Field
                  id={k + "status"}
                  label="区分"
                  options={["確定", "推定", "試算"]}
                />
                <Field id={k + "note"} label="照合メモ" type="text" />
              </div>
              <div className="flex justify-between text-xs">
                <span
                  className={
                    p[k + "status"] === "確定"
                      ? "text-teal-800"
                      : "text-amber-700"
                  }
                >
                  {!p[k + "date"] || num(p[k + "value"]) === null
                    ? "入力途中"
                    : p[k + "date"] <= date
                      ? "起点以前・除外"
                      : p[k + "status"] === "試算" ||
                          (p[k + "kind"] === "借入実行" &&
                            p[k + "status"] !== "確定")
                        ? "試算のみ"
                        : p[k + "status"]}
                </span>
                <button
                  disabled={busy}
                  onClick={() =>
                    patch(
                      Object.fromEntries(
                        Object.keys(p)
                          .filter((x) => x.startsWith(k))
                          .map((x) => [x, ""]),
                      ),
                    )
                  }
                >
                  予定を外す
                </button>
              </div>
            </div>
          );
        })}
        <button
          className={btn}
          disabled={!ready || busy}
          onClick={() => {
            const k = "event/" + Date.now() + "/";
            patch({ [k + "kind"]: eventKinds[0], [k + "status"]: "推定" });
          }}
        >
          ＋ 予定を追加
        </button>
        <Save />
      </Fold>
      <Fold title="資金繰りシミュレーション ｜ 基本予定との差分">
        <p className={note}>
          初月を含め各月末に増減分を入出金。仕入は月商増減×原価率、金額指定を優先。借入は初日実行、月末から元金均等・月利換算。既存予定と重複する金額は入力しないでください。試算条件は保存しません。
        </p>
        <div className={grid}>
          {fields.map((k, i) => (
            <label key={k} className={note}>
              {k}
              <input
                type="number"
                className={input}
                value={a[i] ?? ""}
                onChange={(e) => set({ ...a, [i]: e.target.value })}
              />
            </label>
          ))}
        </div>
        <button
          className="text-sm text-teal-800 underline"
          onClick={() => set({})}
        >
          増減条件をクリア
        </button>
      </Fold>
      {!valid && (
        <p role="alert">
          原価率または仕入額、支払日数、借入時の返済月数を確認してください。
        </p>
      )}
      {(
        [
          ["基本予定", base, active],
          ["試算", sim, compare],
        ] as const
      ).map(
        ([label, v, ok]) =>
          ok && (
            <Cards
              key={label}
              items={[
                [label + " 最低残高", fmt(v.low)],
                ["最低日", v.when],
                ["不足開始日", v.short || "登録範囲でなし"],
                [
                  "確保額との差",
                  floor === null ? "未設定" : fmt(diff(v.low, floor)),
                ],
              ]}
            />
          ),
      )}
      {(active || compare) && (
        <>
          <Chart
            labels={["基本期末", "試算期末"]}
            rows={base.rows.map((r, i) => [
              r.to,
              active ? r.close : null,
              compare ? sim.rows[i].close : null,
            ])}
          />
          <Table
            labels={[
              "期間末",
              "期首",
              "入金（確定 / 推定）",
              "出金（確定 / 推定）",
              "期末",
              "試算期末",
              "差額",
            ]}
            rows={base.rows.map((r, i) => [
              r.to,
              active ? fmt(r.open) : "未取得",
              r.count ? (
                <>
                  {fmt(r.incoming)}{" "}
                  <small className="text-teal-800">
                    （{fmt(r.certainIn)} / {fmt(r.incoming - r.certainIn)}）
                  </small>
                </>
              ) : (
                "予定なし"
              ),
              r.count ? (
                <>
                  {fmt(r.out)}{" "}
                  <small className="text-amber-800">
                    （{fmt(r.certainOut)} / {fmt(r.out - r.certainOut)}）
                  </small>
                </>
              ) : (
                "予定なし"
              ),
              active ? fmt(r.close) : "未取得",
              compare ? fmt(sim.rows[i].close) : "未設定",
              compare && active ? fmt(sim.rows[i].close - r.close) : "—",
            ])}
          />
          <p className={note}>
            入出金は確定＋推定。日中最低残高は同日出金を先に反映。月表示は初月の残期間を含みます。
          </p>
        </>
      )}
    </div>
  );
}
export function CashPanel({
  s,
  closings,
  month,
  warning,
  preview,
}: {
  s: FinanceSnapshot;
  closings: Closing[];
  month: string;
  warning?: string;
  preview: string;
}) {
  const { p } = usePlan();
  const { patch, ready, busy } = usePlan();
  const rows = closings
    .filter((c) => c.month <= month)
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((c) =>
      cashActual(
        closings,
        c,
        s.ledger?.months.find((t) => t.month === c.month)?.netIncome ?? null,
        p,
      ),
    );
  const key = "cf/" + month + "/";
  return (
    <section className="min-w-0 space-y-4 rounded-2xl border bg-white p-3 sm:p-4 sm:p-6">
      <h3 className="font-bold">
        キャッシュフロー実績{" "}
        <span className={note}>独立分析 · 円 · {s.ledger?.asOf}</span>
      </h3>
      <p className={note}>
        選択月 {month} までの月次。
        {preview && "速報の未収・未払は現金に加えません。"}{" "}
        帳簿の現金及び預金と銀行連携の実残高は別集計です。
      </p>
      <Chart
        labels={["営業CF", "投資CF", "財務CF"]}
        rows={rows.map((r) => [r.m, r.operating, r.invest, r.finance])}
      />
      <Table
        labels={[
          "月",
          "月初",
          "営業CF",
          "投資CF",
          "財務CF",
          "純増減",
          "月末",
          "未分類残差",
          "照合差",
        ]}
        rows={rows.map((r) => [
          r.m,
          fmt(r.open),
          fmt(r.operating) +
            (r.estimated && r.operating !== null
              ? " 推計"
              : r.fromRows
                ? " 明細"
                : r.operating !== null
                  ? " 入力"
                  : ""),
          fmt(r.invest),
          fmt(r.finance),
          fmt(r.change),
          fmt(r.close),
          fmt(r.residual),
          r.unmatched === null
            ? "未照合"
            : r.unmatched === 0
              ? "一致"
              : fmt(r.unmatched),
        ])}
      />
      <Fold title="CFの計算根拠と明細集計額の補完">
        <p className={note}>
          自動取得できない明細は、以下から直接法で集計できます。営業CFの簡易推計は単月純利益＋非資金等調整−売掛金増−商品増＋買掛金増＋未払金増。調整が空欄なら未反映。未分類残差は月末−月初−取得できたCF。3区分が揃うまで未照合です。
          {month}{" "}
          の法人入出金を集計済みの場合は振替を除き、入金を正、出金を負で入力。カードは引落のみ。入力した営業純額を優先します。
        </p>
        <div className={grid}>
          {["営業", "投資", "財務", "非資金等"].map((k) => (
            <Field
              key={k}
              id={key + k}
              label={k + (k === "非資金等" ? "調整" : "CF純額")}
            />
          ))}
        </div>
        <label className={note}>
          法人の全口座分 ·
          1行に日付、重複しない取引ID、区分、符号付き金額（空白またはタブ区切り）。営業・投資・財務を集計し、振替・カード利用は除外します。カード引落は営業等に分類してください。口座番号や氏名は貼らないでください。
          <textarea
            className={input}
            disabled={!ready || busy}
            rows={4}
            maxLength={60000}
            placeholder={month + "-01 a01 営業 10000"}
            value={p[key + "明細"] ?? ""}
            onChange={(e) =>
              patch({
                [key + "明細"]: e.target.value,
                [key + "全件"]: "未確認",
              })
            }
          />
        </label>
        {p[key + "明細"] &&
          (directFlows(
            p[key + "明細"],
            month,
            closings.find((c) => c.month === month)?.asOf ?? "",
          ) ? (
            <Field
              id={key + "全件"}
              label="全件確認で月別純額より優先して反映"
              options={["未確認", "全件確認済み"]}
              fallback="未確認"
            />
          ) : (
            <p role="alert">
              形式・対象期間・取引IDの重複を確認してください。明細は反映していません。
            </p>
          ))}
        <Save />
      </Fold>
      <Future s={s} warning={warning} />
    </section>
  );
}
