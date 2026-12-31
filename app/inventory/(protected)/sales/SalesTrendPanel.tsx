"use client";
import {readSalesTrendYear} from '@/app/actions/salesTrend';
import {useSalesTrend} from '@/lib/inventory/useSalesTrend';
import type {SalesSummaryView} from '@/lib/inventory/salesViewTypes';
import {SalesTrendChart} from './SalesTrendChart';

export function SalesTrendPanel({initial}:{initial:SalesSummaryView}){
  const t=useSalesTrend(initial,readSalesTrendYear);
  return <section aria-label="売上推移の期間">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-bold">直近{t.years}年の推移{t.interval!==1?'（月平均）':''}</h3>
      <div className="flex flex-wrap gap-3">
        <label className="text-xs text-gray-600">表示期間
          <select className="ml-1 min-h-10 rounded-lg border bg-white px-2 font-medium text-gray-900" value={t.years} disabled={t.busy} onChange={e=>void t.select(Number(e.target.value))}>
            {t.choices.map(({n,text})=><option key={n} value={n}>{text}</option>)}
          </select>
        </label>
        <label className="text-xs text-gray-600">集計単位
          <select className="ml-1 min-h-10 rounded-lg border bg-white px-2 font-medium text-gray-900" value={t.interval} onChange={e=>t.setIntervalMonths(Number(e.target.value))}>
            {t.intervals.map(({n,text})=><option key={n} value={n}>{text}</option>)}
          </select>
        </label>
      </div>
    </div>
    <p className="my-2 text-xs text-gray-600" aria-live="polite">{t.range}　{t.note}</p>
    {t.hint&&<p className="mb-2 text-xs text-gray-500">{t.hint}</p>}
    <SalesTrendChart key={t.years+'-'+t.interval} points={t.points}/>
  </section>;
}
