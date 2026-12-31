"use client";
import {readSalesTrendYear} from '@/app/actions/salesTrend';
import {useSalesTrend} from '@/lib/inventory/useSalesTrend';
import type {SalesSummaryView} from '@/lib/inventory/salesViewTypes';
import {SalesTrendChart} from './SalesTrendChart';

export function SalesTrendPanel({initial}:{initial:SalesSummaryView}){
  const t=useSalesTrend(initial,readSalesTrendYear);
  return <section aria-label="売上推移の期間">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-bold">直近{t.years*12}ヶ月の推移</h3>
      <div className="flex flex-wrap gap-1">{t.choices.map(({n,text})=>
        <button type="button" key={text} aria-pressed={n===t.years} disabled={t.busy}
          onClick={()=>void t.select(n)}
          className="min-h-10 rounded-md border px-3 text-xs font-medium aria-pressed:bg-slate-900 aria-pressed:text-white disabled:opacity-60">{text}</button>)}</div>
    </div>
    <p className="my-2 text-xs text-gray-600" aria-live="polite">{t.range}　{t.note}</p>
    <SalesTrendChart key={t.years} points={t.points}/>
  </section>;
}
