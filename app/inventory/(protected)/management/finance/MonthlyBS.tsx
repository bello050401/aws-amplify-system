import {StatementCards} from './StatementCards';
import {CapitalCharts} from './CapitalCharts';
import {DebtCharts} from './DebtCharts';
import {RatioCharts} from './RatioCharts';

import {blocks,endOf,startOf,type Closing} from '@/lib/finance/closing';
import {forecastBS} from '@/lib/finance/forecastBS';
import type {Flash} from '@/lib/finance/flash';

import type {BalanceSheetMonth,LedgerMonth} from '@/lib/finance/model';

export function MonthlyBS({preview,select,setPreview,closings,summary,month,reports=[],ledger=[]}:{preview:string,select:(x:string)=>void,setPreview:(x:string)=>void,reports?:Flash[],ledger?:LedgerMonth[],closings:Closing[],summary?:BalanceSheetMonth,month:string}){
 const official=closings.find(x=>x.month===month);
 const options=reports.filter(f=>!f.final).map(f=>{
  const base=closings.find(x=>x.month===f.month),pl=ledger.find(x=>x.month===f.month);
  return {month:f.month,result:base&&pl?forecastBS(base,pl,f):null};
 });
 const estimate=options.find(x=>x.month===preview)?.result;
 const c=estimate?.closing??official;
 const money=(value:number)=>value.toLocaleString('ja-JP')+'円';
 const sections=c?blocks(c):[];
 function table(i:number){
  const b=sections[i];
  return <table key={i} className="w-full table-fixed text-sm tabular-nums">
   <caption className="bg-teal-900 px-3 py-2 text-left font-bold text-white">{b.label}</caption>
   <thead className="text-xs text-slate-500"><tr><th className="p-2 text-left">科目</th><th className="w-[40%] p-2 text-right">金額（円）</th></tr></thead>
   <tbody>{b.rows.map(({label,value,depth},index)=><tr key={index} className={label.startsWith('速報調整')?'bg-amber-50 text-amber-950':depth?'border-t border-slate-100':'bg-slate-100 font-bold'}>
    <th scope="row" style={{paddingLeft:10+depth*9}} className="py-2 text-left font-inherit" ><span style={{fontWeight:depth?400:700}}>{label}</span></th>
    <td className={'px-2 text-right '+(value<0?'text-red-700':'')}>{value.toLocaleString('ja-JP')}</td>
   </tr>)}</tbody>
   <tfoot className="bg-teal-50 font-bold text-teal-950"><tr><th className="p-2 text-left">{b.label}合計</th><td className="px-2 text-right">{b.total.toLocaleString('ja-JP')}</td></tr></tfoot>
  </table>;
 }
 return <div className="space-y-3">
  <h4 className="font-bold">貸借対照表（BS）</h4>
  <div className="my-3 grid grid-cols-[auto_1fr] items-center gap-2 text-sm md:grid-cols-[auto_auto_1fr]">
   <button type="button" aria-pressed={!estimate} onClick={()=>setPreview('')} className={'rounded-lg border px-3 py-2 font-bold '+(!estimate?'bg-teal-900 text-white':'bg-white')}>選択期間</button>
   {!estimate&&<label className="col-span-2 row-start-2 flex flex-wrap items-center gap-2 md:col-span-1 md:col-start-2 md:row-start-1">
   <span>{c?.confirmed?.start??startOf(c?.month??month)} 〜</span>
   <select className="rounded-lg border bg-white p-2" aria-label="貸借対照表の終了日" value={c?.month??''} onChange={e=>{setPreview('');select(e.target.value);}}>
    {!c&&<option value="">{month}（明細未取得）</option>}
    {closings.map(x=><option key={x.month} value={x.month}>{x.confirmed?x.confirmed.label+'確定 ':''}{endOf(x.month)}{x.asOf!==endOf(x.month)?'（月途中）':''}</option>)}
   </select>
  </label>}
   <div className="col-start-2 row-start-1 flex flex-wrap justify-end gap-2 md:col-start-3">
   {options.map(o=><button key={o.month} type="button" disabled={!o.result} aria-pressed={!!estimate&&preview===o.month}
    className={'rounded-lg border px-3 py-2 font-bold disabled:opacity-50 '+(estimate&&preview===o.month?'bg-amber-800 text-white':'border-amber-300 text-amber-900')}
    onClick={()=>{select(o.month);setPreview(o.month);}}>{endOf(o.month).slice(options.length>1?0:5).replaceAll('-','/')} 速報予測</button>)}
   </div>
  </div>
  {options.some(o=>!o.result)&&<p className="mb-2 text-xs">月末の帳簿明細と損益が揃うまで該当月の予測は表示できません。</p>}
  {c?<>{!estimate&&<p className="mb-3 text-xs text-slate-600">{c.confirmed?c.confirmed.label+' 確定決算書':'マネーフォワード 決算書'} · {c.asOf} 時点の帳簿残高。銀行の実残高とは異なります。</p>}
   {estimate&&<p className="text-xs text-amber-800">{endOf(c.month)} 速報予測（未確定）</p>}
   <StatementCards forecast={!!estimate} items={sections.map(b=>({label:b.label.replace(/の部$/,''),value:b.total,highlight:b.label.startsWith('純資産')}))}/>
   <details className="rounded-lg border text-sm">
   <summary className="cursor-pointer px-3 py-2 font-semibold text-teal-900">科目別明細・貸借合計</summary>
   <div className="grid gap-4 lg:grid-cols-2"><div>{table(0)}</div><div>{table(1)}{table(2)}
    <div className="flex flex-wrap justify-between gap-2 bg-teal-900 p-3 text-sm font-bold text-white"><span>負債・純資産の部合計</span><span>{(sections[1].total+sections[2].total).toLocaleString('ja-JP')} 円</span></div></div></div>
   </details>
   <RatioCharts closings={closings} selected={c} forecast={estimate??undefined} select={m=>{if(estimate&&m===c.month)return;setPreview('');select(m);}}/>
   <CapitalCharts closings={closings} selected={c.month} ledger={ledger} forecast={estimate?reports.find(f=>f.month===c.month):undefined} select={m=>{if(estimate&&m===c.month)return;setPreview('');select(m);}}/>
   <DebtCharts closings={closings} selected={c.month} ledger={ledger} reports={reports} select={m=>{setPreview('');select(m);}}/>
   {estimate&&<details key={preview} className="mt-3 text-sm text-slate-600">
    <summary className="cursor-pointer py-2 font-bold">純資産の予測範囲と計算の前提</summary>
    <div className="space-y-2 rounded-lg bg-amber-50 p-3 text-amber-950">
    <p>純資産の予測範囲 {money(estimate.low)} 〜 {money(estimate.high)} ／ 帳簿からの増減 {money(estimate.delta)}</p>
    <p>黄色の行は帳簿との差額です。追加売上は未回収、原価差は在庫の増減、追加販管費は未払いと仮定。預金・営業外損益・税額は帳簿のままです。</p>
    <p>当座比率は帳簿の当座資産に売上差額を加え、追加販管費を含む流動負債で割って算出。在庫は含みません。</p>
    <p>入出金の消込や未計上の仕入は未反映です。資金繰りには実際の銀行残高を確認してください。</p>
    </div>
   </details>}
  </>:<p className="text-sm">科目明細は未取得です。{summary&&'資産 '+summary.assets.toLocaleString()+'円 ／ 負債 '+summary.liabilities.toLocaleString()+'円 ／ 純資産 '+summary.equity.toLocaleString()+'円'}</p>}
 </div>;
}
