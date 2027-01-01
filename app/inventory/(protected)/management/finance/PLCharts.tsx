import {useState,useEffect} from 'react';
import {monthlyKpis,type HistoricalKpi} from '@/lib/finance/pl';
import type {FinanceSnapshot} from '@/lib/finance/model';
import type {Flash} from '@/lib/finance/flash';

type Props={
 snapshot:FinanceSnapshot;selected:string;forecast?:Flash;history?:HistoricalKpi[];
 choose:(month:string)=>void;
};
const colors=['#0f766e','#2458b5','#7142a0'];
const amber='#b45309';
const serial=(m:string)=>Number(m.slice(0,4))*12+Number(m.slice(5));
export function PLCharts({snapshot,selected,forecast,choose,history}:Props){
 const [year,setYear]=useState('');
 const [focus,setFocus]=useState('');
 const [hover,setHover]=useState('');
 useEffect(()=>{setFocus('');setHover('');setYear(y=>y&&!selected.startsWith(y)?'':y);},[selected,forecast?.month]);
 const charts=monthlyKpis(snapshot,selected,forecast,history);
 if(!charts.length)return null;
 const all=charts[0].points;
 const years=[...new Set(all.map(p=>p.month.slice(0,4)))];
 const filter=(m:string)=>!year||m.startsWith(year);
 const visible=all.filter(p=>filter(p.month));
 const first=visible[0]??all[0],last=visible.at(-1)??all.at(-1)!;
 const span=serial(last.month)-serial(first.month);
 const x=(m:string)=>span?3+94*(serial(m)-serial(first.month))/span:50;
 const current=[hover,focus,selected,last.month].map(m=>visible.find(p=>p.month===m)).find(Boolean)??last;
 function pick(month:string){
  setHover('');
  setFocus(month);
  if(!all.find(p=>p.month===month)?.reference)choose(month);
 }
 const ticks=visible.filter((p,i)=>span<=5||i===0||i===visible.length-1||
  (span>14?p.month.endsWith('-01'):Number(p.month.slice(5))%3===0)&&x(p.month)>14&&x(p.month)<87);
 return <div className="space-y-3 border-t pt-5" role="region" aria-label="PLの月別推移">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <h5 className="font-bold">KPIの月別推移</h5>
   <div className="flex flex-wrap gap-2 text-sm">
    <select className="rounded-lg border bg-white p-2" aria-label="推移の表示年" value={year} onChange={e=>{setYear(e.target.value);setFocus('');setHover('');}}>
     <option value="">全期間</option>{years.map(y=><option key={y} value={y}>{y}年</option>)}
    </select>
    <select className="rounded-lg border bg-white p-2" aria-label="推移の注目月" value={current.month} onChange={e=>pick(e.target.value)}>
     {visible.map(p=><option key={p.month} value={p.month}>{p.month.replace('-','/')} {p.source}</option>)}
    </select>
   </div>
  </div>
  <p className="text-xs text-slate-600">{first.month.replace('-','/')} 〜 {last.month.replace('-','/')}　月別・単月値　｜　破線は参考値・月途中、橙色は速報</p>
  {!history&&<p className="text-xs text-amber-800">過去の管理資料を読み込めませんでした。</p>}
  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
   {charts.map(({name,points},index)=>{
    const color=colors[index%3];
    const list=points.filter(p=>filter(p.month));
    const point=points.find(p=>p.month===current.month)!;
    const nums=list.flatMap(p=>p.value??[]);
    const lo=Math.min(...nums),hi=Math.max(...nums);
    const y=(v:number)=>hi===lo?50:88-76*(v-lo)/(hi-lo);
    function nearest(e:React.MouseEvent<HTMLDivElement>){
     const rect=e.currentTarget.getBoundingClientRect();
     const pos=100*(e.clientX-rect.left)/rect.width;
     return list.reduce((a,b)=>Math.abs(x(a.month)-pos)<Math.abs(x(b.month)-pos)?a:b,first).month;
    }
    return <div key={name} className="min-w-0 rounded-xl border p-3 tabular-nums">
     <div className="flex flex-wrap items-center justify-between gap-1">
      <strong style={{color}}>{name}</strong>
      <span className="text-xs text-slate-600">{point.month.replace('-','/')} {point.source}{point.partial?'・月途中':''}</span>
     </div>
     <div className="my-1 flex flex-wrap items-baseline justify-between gap-1">
      <span className={'text-xl font-bold '+(point.flash?'text-amber-800':'')}>{point.label}</span>
      {point.delta&&<span className="text-xs text-slate-600">前月比 {point.delta}</span>}
     </div>
     <div className="relative h-28 cursor-crosshair" onPointerLeave={()=>setHover('')} onPointerMove={e=>{if(e.pointerType==='mouse')setHover(nearest(e));}} onClick={e=>pick(nearest(e))}>
      <svg aria-hidden="true" className="pointer-events-none h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
       {[12,50,88].map(v=><line key={v} x1={0} x2={100} y1={v} y2={v} stroke="#e2e8f0"/>)}
       {lo<0&&hi>0&&<line x1={0} x2={100} y1={y(0)} y2={y(0)} stroke="#94a3b8"/>}
       <line x1={x(point.month)} x2={x(point.month)} y1={0} y2={100} stroke="#94a3b8" vectorEffect="non-scaling-stroke"/>
       {list.map((p,j)=>{
        const prev=list[j-1];
        if(!prev||!p.consecutive||p.value===null||prev.value===null)return null;
        const estimated=p.flash||prev.flash;
        return <line key={p.month} x1={x(prev.month)} x2={x(p.month)} y1={y(prev.value)} y2={y(p.value)} vectorEffect="non-scaling-stroke" stroke={estimated?amber:color} strokeWidth="2" strokeDasharray={estimated||p.reference||prev.reference||p.partial||prev.partial?'4 2':undefined}/>;
       })}
      </svg>
      {!nums.length&&<span className="absolute inset-x-0 top-10 text-center text-sm text-slate-500">この期間の記録なし</span>}
      {list.map(p=>p.value!==null&&<span key={p.month} className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border" style={{top:y(p.value)+'%',left:x(p.month)+'%',width:p===point?10:5,height:p===point?10:5,borderColor:p.flash?amber:color,background:p.flash?amber:p===point?color:'white'}}/>)}
     </div>
     <div className="relative mt-1 h-5 text-xs text-slate-500">{ticks.map((p,i)=><span key={p.month} className="absolute" style={{left:x(p.month)+'%',transform:'translateX('+(i===0?'-20%':i===ticks.length-1?'-80%':'-50%')+')'}}>{span>14?(p.month===last.month&&p.month.slice(5)!=='01'?p.month.slice(2).replace('-','/'):p.month.slice(0,4)):Number(p.month.slice(5))+'月'}</span>)}</div>
    </div>;
   })}
  </div>
  <details className="text-xs leading-6 text-slate-600"><summary className="cursor-pointer">集計元と欠測月について</summary>
   <p>MF帳簿を優先。過去の参考月を選ぶとグラフだけが切り替わります。欠測は「—」で表示します。</p>
   <p>2022年は申告用の販売明細で確認した取引のみ。2月・4月は記録なし。2023年上期は収支まとめ、下期は売上表で営業利益は未取得です。</p>
   <p>2024〜25年は各年の収支表、2026年1〜9月は旧試算表。5月に法人化。旧試算表の粗利は仕入原価率による概算です。</p>
  </details>
 </div>;
}
