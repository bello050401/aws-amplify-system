import {useState} from 'react';
import {flashView,type Flash} from '@/lib/finance/flash';

const yen=(n:number)=>n.toLocaleString('ja-JP')+'円';
export function FlashReport({reports}:{reports:Flash[]}){
 const [month,setMonth]=useState('');
 const sorted=[...reports].sort((a,b)=>b.month.localeCompare(a.month));
 const f=sorted.find(x=>x.month===month)??sorted[0];
 if(!f)return null;
 const v=flashView(f),a=v.actual,z=f.final;
 return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 tabular-nums shadow-sm md:p-6">
  <div className="flex flex-wrap items-center gap-3">
   <h3 className="font-bold">月次業績</h3>
   <span className={'rounded-full px-3 py-1 text-sm font-bold '+(z?'bg-teal-100 text-teal-900':'bg-amber-100 text-amber-900')}>{z?'確定':'速報・未確定含む'}</span>
   <select className="ml-auto rounded-lg border bg-white p-2 text-sm" aria-label="月次業績の対象月" value={f.month} onChange={e=>setMonth(e.target.value)}>
    {sorted.map(x=><option key={x.month} value={x.month}>{x.month} · {x.final?'確定':'速報'}</option>)}
   </select>
  </div>
  <div className="rounded-xl bg-teal-950 p-4 text-white">
   <div className="text-sm">{f.month}　営業利益{z?'（確定）':'見込み'}</div>
   <div className="my-1 text-3xl font-bold">{yen(v.profit)}</div>
   <p className="text-sm">{z?'速報との差 '+(v.profit>v.projected?'+':'')+yen(v.profit-v.projected):'費用の想定幅を反映　'+yen(v.min)+' 〜 '+yen(v.max)}</p>
  </div>
  <div className="grid grid-cols-2 gap-2 md:grid-cols-4">{['売上高','売上原価','粗利益','販管費'].map((label,i)=>
   <div key={label} className="rounded-lg bg-slate-50 p-3"><div className="text-xs text-slate-500">{label}</div><b>{yen([a.revenue,a.cost,a.revenue-a.cost,a.expenses][i])}</b></div>)}</div>
  <p className="text-sm leading-6">{z?z.date+' 確定確認 · '+z.evidence:f.asOf+' 作成 · 経営判断用。売上・原価を固定し、未確定の費用を試算。経理の締めを確認後に確定へ切り替えます。'}</p>
  {!z&&<p className="rounded-lg bg-sky-50 p-3 text-sm">荷造運賃の予測　{yen(v.freight[1])} 〜 {yen(v.freight[2])}（外注倉庫費は別）</p>}
  <details><summary className="cursor-pointer text-sm font-bold">{z?'当初の速報と確定の比較':'速報の内訳・計算根拠'}</summary>
   {z&&<p className="py-2 text-sm">当初速報　営業利益 {yen(v.projected)} ／ 売上 {yen(f.revenue)} ／ 原価 {yen(f.cost)} ／ 販管費 {yen(v.estimate.expenses)}</p>}
   <ul className="my-3 list-disc space-y-2 pl-5 text-sm">{f.notes.map((n,i)=><li key={i}>{n}</li>)}</ul>
   {v.items.map(([name,amount,low,high,basis])=><div className="border-t py-3 text-sm" key={name}><div className="flex flex-wrap justify-between gap-1"><b>{name}</b><b>{yen(amount)}</b></div>
    {low!==high&&<p className="text-right text-xs">{yen(low)} 〜 {yen(high)}</p>}<p className="mt-1 text-xs leading-5 text-slate-600">{basis}</p></div>)}
  </details>
 </section>;
}
