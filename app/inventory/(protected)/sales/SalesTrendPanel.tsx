"use client";
import {useState} from 'react';
import {barAmount,barDetail,barYear,barsHint,type SalesBar} from '@/lib/inventory/salesBars';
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
    {initial.salesBars?.years.length ? <div className="mt-5 border-t pt-4">
      <p className="text-xs leading-5 text-gray-500">売上記録の開始から選択月まで。{barsHint}</p>
      <BarChart title="半年ごとの売上高" bars={initial.salesBars.halves}/>
      <BarChart title="年商" bars={initial.salesBars.years}/>
    </div> : <p className="mt-3 text-xs text-gray-500">半年ごとの売上高・年商は集計データがありません。</p>}
  </section>;
}

function BarChart({title,bars}:{title:string;bars:SalesBar[]}){
  const [active,setActive]=useState(bars.length-1);
  const high=Math.max(1,...bars.map(b=>b.total));
  const selected=bars[active]??bars[bars.length-1];
  return <section aria-label={title} className="mt-5">
    <div className="flex items-baseline justify-between">
      <h4 className="text-sm font-bold text-slate-800">{title}</h4>
      <span className="text-xs text-slate-500">万円</span>
    </div>
    <div className="relative mt-2 flex h-44 items-stretch">
      {[0,1,2,3].map(i=><div key={i} aria-hidden className="pointer-events-none absolute inset-x-0 border-t border-slate-100" style={{bottom:24+i*42}}/>)}
      {bars.map((b,i)=><button key={b.year+'-'+b.half} type="button" aria-label={barDetail(b)} aria-pressed={b===selected}
        className="relative flex min-w-0 flex-1 flex-col items-center justify-end rounded-sm text-[10px] tabular-nums hover:bg-slate-50 focus-visible:outline-blue-600"
        onFocus={()=>setActive(i)} onMouseEnter={()=>setActive(i)} onClick={()=>setActive(i)}>
        <span className={(bars.length>8?'hidden sm:block ':'')+'mb-1 font-semibold text-slate-700'}>{barAmount(b)}</span>
        <span aria-hidden className="w-3/5 max-w-20 rounded-t-sm" style={{height:Math.max(b.total?2:0,126*b.total/high),background:b.half?'#28655a':'#315b92',opacity:b.incomplete?0.5:1}}/>
        <span className="h-6 whitespace-nowrap pt-1" style={{fontWeight:b===selected?700:400}}>{bars.length<=6?'20':''}{barYear(b)}</span>
      </button>)}
    </div>
    <p aria-live="polite" className="rounded-md bg-slate-50 px-2 py-2 text-right text-xs font-semibold tabular-nums text-slate-800">{barDetail(selected)}</p>
  </section>;
}
