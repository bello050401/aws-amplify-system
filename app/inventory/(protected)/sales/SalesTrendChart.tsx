"use client";

import { useState } from "react";
import {type TrendPoint as SalesTrendPoint, trendInventoryLabel as inventoryTrendLabel, stockEstimateHint,periodLabel,axisLabel,dotSize} from "../../../../lib/inventory/salesTrendPeriods";
import { salesChart } from "../../../../lib/inventory/salesChart";


const HEIGHT = 220;
const PADDING = { top: 28, right: 16, bottom: 24, left: 8 };

/**
 * BELLO統合改修 master指示書(2026-08-29統合改修版) §20/§21: 売上画面の
 * 12ヶ月推移グラフ(売上高・粗利益、レスポンシブ、ツールチップ)。
 *
 * チャート専用ライブラリ(recharts等)を新規導入せず、素のSVGで実装
 * している — package.jsonにチャートライブラリが一つも入っておらず、
 * このアプリ全体がここまで一貫して「小さな要件にはライブラリを足さず
 * 自前で書く」判断をしてきている(サムネイル表示・ページング・日付欄
 * 等、すべて自前実装)ことに合わせた。データ点は12点のみ・折れ線2本
 * だけなので、専用ライブラリが要るほどの複雑さではない。
 *
 * ── 2026-09-11 追加修正: 未集計/取得エラーの月を0円と混同しない ────
 *
 * 各点は`status`("ok"/"missing"/"error")を持つ(lib/inventory/salesView.ts
 * のloadSalesSummary参照、Inventoryを読まずに集計テーブルだけから
 * 作った推移データ)。"ok"でない月は折れ線をそこで途切れさせ(0円の
 * 位置に線をつながない)、塗りつぶさない輪(missingは灰色、errorは赤)
 * で「値を持たない」ことを示す——0円の実績と区別できないまま線を
 * つなぐと、未集計の月がグラフ上だけ「売上ゼロだった月」に見えて
 * しまうため。
 */
export function SalesTrendChart({ points }: { points: SalesTrendPoint[] }) {
  const WIDTH = 640;
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const { plotWidth, plotHeight, xFor, yFor, salesPath, profitPath, inventoryPath, sellingPath, inventoryYFor, inventoryMax, padding } = salesChart(points, WIDTH, HEIGHT);

  const radius=dotSize(points.length,plotWidth);
  const hovered = hoverIndex != null ? points[hoverIndex] : null;
  const yen = (n: number) => `¥${n.toLocaleString("ja-JP")}`;
  const statusLabel = (status: SalesTrendPoint["status"]) => (status === "missing" ? "未集計" : status === "error" ? "取得エラー" : null);

  return (
    <div>
      <div className="mb-1.5 flex items-center flex-wrap gap-4 text-[11px] text-gray-500">
        <span className="flex items-center gap-1">
          <span className="inline-block h-0.5 w-3 bg-gray-900" aria-hidden />
          売上高
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-0.5 w-3 bg-emerald-500" aria-hidden />
          粗利益
        </span>
        <span className="flex items-center gap-1"><span className="inline-block h-0.5 w-3 bg-amber-600" aria-hidden />在庫金額（右軸・円）</span>
        <span className="flex items-center gap-1"><span className="inline-block h-0.5 w-3 bg-blue-600" aria-hidden />販売中（右軸・円）</span>
      </div>
      <div>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="w-full" role="img" aria-label={(points[0]?.average?"月平均":"直近"+points.length+"ヶ月")+"の売上高・粗利益・在庫金額推移"}>
        {/* 横軸ラベル(年またぎが分かるよう、1月は「2026/1」、それ以外は「3」のように表示) */}
        {points.map((p, i) => (
          <text key={`x-${i}`} x={xFor(i)} y={HEIGHT - 6} textAnchor={i===0?"start":"middle"} className="fill-gray-500" style={{ fontSize: 11 }}>
            {axisLabel(p,i,points.length,plotWidth)}
          </text>
        ))}

        <text x={padding.left} y={12} style={{fontSize:9}} fill="#6b7280">売上高・粗利益（円・共通縮尺）</text>
        <text x={WIDTH-2} y={12} textAnchor="end" style={{fontSize:9}} fill="#b45309">在庫金額（右軸・円）</text>
        {[0, 0.5, 1].map(ratio => <text key={ratio} x={WIDTH-2} y={inventoryYFor(inventoryMax*ratio)+3} textAnchor="end" style={{fontSize:8}} fill="#b45309">{Math.round(inventoryMax*ratio).toLocaleString('ja-JP')}</text>)}
        <path d={inventoryPath} fill="none" stroke="#d97706" strokeWidth={2} />
        <path d={sellingPath} stroke="#2563eb" fill="none" strokeWidth={2} />
        <path d={salesPath} fill="none" stroke="#111827" strokeWidth={2} />
        <path d={profitPath} fill="none" stroke="#10b981" strokeWidth={2} />

        {points.map((p, i) => {
          const left=i===0?0:(xFor(i-1)+xFor(i))/2;
          const right=i===points.length-1?WIDTH-padding.right+8:(xFor(i)+xFor(i+1))/2;
          const label = statusLabel(p.status);
          const ringColor = p.status === "error" ? "#dc2626" : "#9ca3af";
          return (
            <g key={`pt-${i}`}>
              {p.status === "ok" ? (
                <>
                  <circle cx={xFor(i)} cy={yFor(p.totalSales)} r={radius} fill="#111827" />
                  <circle cx={xFor(i)} cy={yFor(p.totalGrossProfit)} r={radius} fill="#10b981" />
                </>
              ) : (
                // 値を持たない月は塗りつぶさない輪1つだけ(0円の位置に点を打たない)。
                <circle cx={xFor(i)} cy={yFor(0)} r={radius} fill="white" stroke={ringColor} strokeWidth={1.5} />
              )}
              {p.inventory?.status === 'ok' && p.inventory.total !== undefined && <circle cx={xFor(i)} cy={inventoryYFor(p.inventory.total)} r={radius} fill="#d97706" />}
              {p.inventory?.status==='ok' && p.inventory.selling!==undefined && <circle cx={xFor(i)} cy={inventoryYFor(p.inventory.selling)} r={radius} fill="#2563eb"/>}
              {/* ホバー/フォーカス用の透明な当たり判定列 — 点そのものは小さいため、月ごとに縦に細長い矩形を敷いて操作しやすくする。 */}
              <rect
                x={left}
                y={PADDING.top}
                width={right-left}
                height={plotHeight}
                fill="transparent"
                tabIndex={0}
                role="button"
                aria-label={`${inventoryTrendLabel(p)} / ${
                  p.status === "ok"
                    ? `${periodLabel(p)}: 売上高 ${yen(p.totalSales)}, 粗利益 ${yen(p.totalGrossProfit)}`
                    : `${periodLabel(p)}: ${label}`
                }`}
                onClick={() => setHoverIndex(i)}
                onMouseEnter={() => setHoverIndex(i)}
                onKeyDown={e=>{if(e.key==="Enter"||e.key===" ")setHoverIndex(i);}}
                onFocus={() => setHoverIndex(i)}
              />
            </g>
          );
        })}

        {hoverIndex != null && (
          <line pointerEvents="none" x1={xFor(hoverIndex)} x2={xFor(hoverIndex)} y1={PADDING.top} y2={PADDING.top + plotHeight} stroke="#d1d5db" strokeWidth={1} />
        )}
      </svg>
      <div aria-live="polite" className="min-h-24 rounded-lg bg-slate-50 p-3 text-xs leading-5 tabular-nums text-slate-700">
        {hovered ? <>
          <strong>{periodLabel(hovered)}</strong>
          <div>{hovered.status==='ok'?'売上高 '+yen(hovered.totalSales)+' / 粗利益 '+yen(hovered.totalGrossProfit):statusLabel(hovered.status)}</div>
          <div>{inventoryTrendLabel(hovered)}</div>
        </>:'グラフにマウスを合わせるか、タップすると内訳を表示します。'}
      </div>
      {points.some(p=>p.inventory?.estimated||p.inventory?.sellingEstimated)&&<p className="mt-2 text-xs text-gray-500">{stockEstimateHint}</p>}
      </div>
    </div>
  );
}
