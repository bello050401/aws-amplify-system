import {RatioCharts} from './RatioCharts';
import {useState} from 'react';
import {blocks,endOf,startOf,type Closing} from '@/lib/finance/closing';
import type {BalanceSheetMonth} from '@/lib/finance/model';

export function MonthlyBS({closings,summary,month}:{closings:Closing[],summary?:BalanceSheetMonth,month:string}){
 const [selection,select]=useState('');
 const c=closings.find(x=>x.month===(selection||month));
 const sections=c?blocks(c):[];
 function table(i:number){
  const b=sections[i];
  return <table key={i} className="w-full table-fixed text-sm tabular-nums">
   <caption className="bg-teal-900 px-3 py-2 text-left font-bold text-white">{b.label}</caption>
   <thead className="text-xs text-slate-500"><tr><th className="p-2 text-left">科目</th><th className="w-[40%] p-2 text-right">金額（円）</th></tr></thead>
   <tbody>{b.rows.map(({label,value,depth},index)=><tr key={index} className={depth?'border-t border-slate-100':'bg-slate-100 font-bold'}>
    <th scope="row" style={{paddingLeft:10+depth*9}} className="py-2 text-left font-inherit" ><span style={{fontWeight:depth?400:700}}>{label}</span></th>
    <td className={'px-2 text-right '+(value<0?'text-red-700':'')}>{value.toLocaleString('ja-JP')}</td>
   </tr>)}</tbody>
   <tfoot className="bg-teal-50 font-bold text-teal-950"><tr><th className="p-2 text-left">{b.label}合計</th><td className="px-2 text-right">{b.total.toLocaleString('ja-JP')}</td></tr></tfoot>
  </table>;
 }
 return <div className="border-t pt-5">
  <h4 className="font-bold">貸借対照表（BS）</h4>
  <label className="my-3 flex flex-wrap items-center gap-2 text-sm">選択期間
   <span>{startOf(c?.month??month)} 〜</span>
   <select className="rounded-lg border bg-white p-2" aria-label="貸借対照表の終了日" value={c?.month??''} onChange={e=>select(e.target.value)}>
    {!c&&<option value="">{month}（明細未取得）</option>}
    {closings.map(x=><option key={x.month} value={x.month}>{endOf(x.month)}{x.asOf!==endOf(x.month)?'（月途中）':''}</option>)}
   </select>
  </label>
  {c?<><p className="mb-3 text-xs text-slate-600">マネーフォワード 決算書 · {c.asOf} 時点の帳簿残高。銀行の実残高とは異なります。</p>
   <div className="grid gap-4 lg:grid-cols-2"><div>{table(0)}</div><div>{table(1)}{table(2)}
    <div className="flex flex-wrap justify-between gap-2 bg-teal-900 p-3 text-sm font-bold text-white"><span>負債・純資産の部合計</span><span>{(sections[1].total+sections[2].total).toLocaleString('ja-JP')} 円</span></div></div></div>
   <RatioCharts closings={closings} selected={c} select={select}/>
  </>:<p className="text-sm">科目明細は未取得です。{summary&&'資産 '+summary.assets.toLocaleString()+'円 ／ 負債 '+summary.liabilities.toLocaleString()+'円 ／ 純資産 '+summary.equity.toLocaleString()+'円'}</p>}
 </div>;
}
