"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { N, Plan } from "@/lib/finance/decision";
const api = "/api/inventory/finance/plan";
const Context = createContext({
  p: {} as Plan,
  patch: (() => {}) as (a: Plan) => void,
  ready: false,
  dirty: false,
  busy: false,
  message: "",
  save: () => {},
  load: () => {},
});
export const usePlan = () => useContext(Context);
export function PlanProvider({ children }: { children: ReactNode }) {
  const [p, set] = useState<Plan>({}),
    [tag, version] = useState<string | null>(null),
    [message, msg] = useState("設定を取得中…"),
    [dirty, mark] = useState(false),
    [ready, enable] = useState(false),
    [busy, lock] = useState(false),
    [seq, retry] = useState(0);
  useEffect(() => {
    let live = true;
    fetch(api, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const v = await r.json();
        if (!live) return;
        set(v.data);
        version(v.tag);
        enable(true);
        mark(false);
        msg(
          v.at
            ? "設定更新 " + new Date(v.at).toLocaleString("ja-JP")
            : "初期区分・予算未登録",
        );
      })
      .catch(() => {
        if (live) msg("設定未取得・標準区分で仮表示");
      });
    return () => {
      live = false;
    };
  }, [seq]);
  async function save() {
    if (!ready || busy || !dirty) return;
    lock(true);
    try {
      const r = await fetch(api, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: p, tag }),
      });
      if (!r.ok) throw Error(String(r.status));
      const v = await r.json();
      version(v.tag);
      mark(false);
      msg("保存済み " + new Date(v.at).toLocaleString("ja-JP"));
    } catch (e) {
      msg(
        e instanceof Error && e.message === "409"
          ? "他の変更あり・再読込してください"
          : "保存未確認・再読込してください",
      );
      enable(false);
    } finally {
      lock(false);
    }
  }
  return (
    <Context.Provider
      value={{
        p,
        ready,
        busy,
        dirty,
        message,
        save,
        patch: (a) => {
          if (!busy && ready) {
            set((x) => ({ ...x, ...a }));
            mark(true);
          }
        },
        load: () => {
          if (!dirty || confirm("未保存の変更を破棄しますか？")) retry(seq + 1);
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}
export const input =
  "w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm tabular-nums text-slate-900";
export const btn =
  "rounded-lg bg-teal-900 px-3 py-2 text-sm font-bold text-white disabled:opacity-40";
export const note = "text-xs leading-5 text-slate-500";
export const grid = "grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4";
export function Save() {
  const { ready, dirty, busy, message, save, load } = usePlan();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
      <span>
        {dirty ? "未保存 · " : ""}
        {message}
      </span>
      {ready ? (
        <button
          type="button"
          disabled={!dirty || busy}
          className={btn}
          onClick={save}
        >
          分析設定を一括保存
        </button>
      ) : (
        <button type="button" className="underline" onClick={load}>
          設定を再読込
        </button>
      )}
    </div>
  );
}
export function Field({
  id,
  label,
  options,
  type = "number",
  fallback = "",
  min,
  disabled = false,
}: {
  id: string;
  label: string;
  options?: string[];
  type?: string;
  fallback?: string;
  min?: number;
  disabled?: boolean;
}) {
  const { p, patch, ready, busy } = usePlan();
  const common = {
    className: input,
    value: p[id] || fallback,
    disabled: disabled || !ready || busy,
    onChange: (e: { target: { value: string } }) => {
      const v = e.target.value;
      if (
        type === "number" &&
        !options &&
        v &&
        (Math.abs(Number(v)) > 1e12 || (min !== undefined && Number(v) < min))
      )
        return;
      patch({ [id]: v });
    },
  };
  return (
    <label className="block min-w-0 text-xs leading-6 text-slate-600">
      {label}
      {options ? (
        <select {...common}>
          {options.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      ) : (
        <input
          {...common}
          type={type}
          min={min}
          step="any"
          placeholder="未設定"
          maxLength={120}
        />
      )}
    </label>
  );
}
export const fmt = (v: N | undefined, pct = false) =>
  v == null
    ? "未取得"
    : v.toLocaleString("ja-JP", { maximumFractionDigits: pct ? 1 : 0 }) +
      (pct ? "%" : "");
export type Cell = ReactNode;
export function Cards({ items }: { items: [string, Cell][] }) {
  return (
    <dl className={grid}>
      {items.map(([k, v], i) => (
        <div
          key={k}
          className={
            "rounded-xl p-3 " +
            (i === 0 ? "bg-teal-900 text-white" : "bg-slate-50")
          }
        >
          <dt className="text-xs opacity-80">{k}</dt>
          <dd className="mt-1 break-words text-base font-bold tabular-nums sm:text-lg">
            {v}
          </dd>
        </div>
      ))}
    </dl>
  );
}
export function Fold({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <details className="min-w-0 rounded-xl border border-slate-200 bg-white">
      <summary className="cursor-pointer p-4 text-sm font-bold text-teal-900">
        {title}
      </summary>
      <div className="min-w-0 space-y-4 px-3 pb-4 sm:px-4">{children}</div>
    </details>
  );
}
export function Table({ labels, rows }: { labels: string[]; rows: Cell[][] }) {
  return (
    <div className="max-w-full overflow-x-auto">
      <table className="w-full whitespace-nowrap text-right text-xs tabular-nums sm:text-sm">
        <thead>
          <tr>
            {labels.map((x, i) => (
              <th
                className={
                  "bg-slate-100 p-2 " + (!i ? "sticky left-0 text-left" : "")
                }
                key={i}
              >
                {x}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b">
              {r.map((v, j) => (
                <td
                  key={j}
                  className={
                    "p-2 " +
                    (!j
                      ? "sticky left-0 bg-white text-left font-medium "
                      : "") +
                    (typeof v === "string" && v.startsWith("-")
                      ? "text-red-700"
                      : "")
                  }
                >
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
const colors = ["#115e59", "#d97706", "#2563eb", "#9333ea"];
export function Chart({
  labels,
  rows,
  pct = false,
}: {
  labels: string[];
  rows: [string, ...N[]][];
  pct?: boolean;
}) {
  const values = rows
    .flatMap((r) => r.slice(1))
    .filter((v): v is number => typeof v === "number");
  if (!values.length)
    return <p className={note}>グラフに必要な数値が未取得です。</p>;
  const max = Math.max(0, ...values),
    min = Math.min(0, ...values);
  const y = (v: number) => 12 + (116 * (max - v)) / (max - min || 1),
    x = (i: number) =>
      24 + Math.max(0, i) * (472 / Math.max(1, rows.length - 1));
  return (
    <figure className="rounded-xl bg-slate-50 p-3">
      <figcaption className="flex flex-wrap gap-3 text-xs font-semibold">
        {labels.map((l, i) => (
          <span key={l} style={{ color: colors[i] }}>
            {l}
          </span>
        ))}
        <span className="ml-auto">
          {fmt(min, pct)} 〜 {fmt(max, pct)}
          {!pct ? "円" : ""}
        </span>
      </figcaption>
      <svg
        viewBox="0 0 520 154"
        className="mx-auto w-full max-w-3xl"
        role="img"
        aria-label={labels.join("・") + "の推移"}
      >
        {[0, min, max].map((v, i) => (
          <path key={i} d={"M15 " + y(v) + " H505"} stroke="#cbd5e1" />
        ))}
        {rows.map(([k, ...a], i) => (
          <g key={k}>
            {(i % Math.ceil(rows.length / 7) === 0 ||
              i === rows.length - 1) && (
              <text x={x(i)} y={149} textAnchor="middle" fontSize={11}>
                {k.slice(2)}
              </text>
            )}
            {a.map((v, j) => {
              const prev = rows[i - 1]?.[j + 1];
              return v == null ? null : (
                <g key={j}>
                  {typeof prev === "number" && (
                    <line
                      x1={x(i - 1)}
                      x2={x(i)}
                      y1={y(prev)}
                      y2={y(v)}
                      stroke={colors[j]}
                      strokeWidth={2}
                    />
                  )}
                  <circle cx={x(i)} cy={y(v)} fill={colors[j]} r={3}>
                    <title>
                      {k} {labels[j]} {fmt(v, pct)}
                    </title>
                  </circle>
                </g>
              );
            })}
          </g>
        ))}
      </svg>
    </figure>
  );
}
