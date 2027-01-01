import {useEffect,useRef} from 'react';
import {monthlyKpis} from '@/lib/finance/pl';
import type {FinanceSnapshot} from '@/lib/finance/model';
import type {Flash} from '@/lib/finance/flash';

type Props={
 snapshot:FinanceSnapshot;selected:string;forecast?:Flash;flashes:Flash[];
 choose:(month:string)=>void;switchSource:(month:string)=>void;
};
const colors=['#0f766e','#2458b5','#7142a0'];
const amber='#b45309';
export function PLCharts({snapshot,selected,forecast,flashes,choose,switchSource}:Props){
 const charts=monthlyKpis(snapshot,selected,forecast);
 const root=useRef<HTMLDivElement>(null);
 const count=charts[0]?.points.length;
 useEffect(()=>{
  root.current?.querySelectorAll<HTMLElement>('[data-plot]').forEach(box=>{
   const focus=box.querySelector<HTMLElement>('button[aria-pressed=true]');
   box.scrollLeft=focus?focus.offsetLeft+(focus.offsetWidth-box.clientWidth)/2:box.scrollWidth;
  });
 },[selected,count]);
 if(!count)return null;
 return <div ref={root} className="border-t pt-5" role="region" aria-label="PLの月別推移">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <h5 className="font-bold">KPIの月別推移</h5>
   {!!flashes.length&&<div className="flex flex-wrap gap-1 text-sm">
    <button type="button" aria-pressed={!forecast} onClick={()=>switchSource('')} className={'rounded-lg border px-3 py-2 '+(!forecast?'bg-teal-900 text-white':'bg-white')}>MF帳簿</button>
    {flashes.map(f=><button type="button" key={f.month} aria-pressed={forecast===f} onClick={()=>switchSource(f.month)} className={'rounded-lg border border-amber-300 px-3 py-2 '+(forecast===f?'bg-amber-800 text-white':'text-amber-900')}>{f.month.replace('-','/')} 速報</button>)}
   </div>}
  </div>
  <p className="mt-2 text-xs leading-5 text-slate-600" aria-live="polite">
   {charts[0].point?selected.replace('-','/')+' の単月':'月別の帳簿がある期間のみ表示'}　{forecast?'橙色は速報予測、その他は帳簿値。':''}月を選ぶと、上のPLもその月の単月表示に切り替わります。
  </p>
  <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
   {charts.map(({name,points,point,zero},index)=>{
    const color=colors[index%3];
    return <div key={name} className="min-w-0 rounded-xl border p-3 tabular-nums">
     <div className="flex items-center justify-between gap-1">
      <strong style={{color}}>{name}</strong>
      {point?.delta&&<span className="text-xs text-slate-600">前月比 {point.delta}</span>}
     </div>
     <div className={'my-1 text-xl font-bold '+(point?.flash?'text-amber-800':'')}>{point?.label??'—'}</div>
     <div data-plot="" className="mt-2 overflow-x-auto">
      <div className="relative flex" style={{minWidth:points.length*78}}>
       <svg aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-6 h-[72px] w-full" viewBox={'0 0 '+points.length*78+' 72'} preserveAspectRatio="none">
        {[12,36,60].map(y=><line key={y} x1={0} x2="100%" y1={y} y2={y} stroke="#e2e8f0"/>)}
        {zero!==null&&<line x1={0} x2="100%" y1={zero} y2={zero} stroke="#94a3b8" strokeDasharray="3 3"/>}
        {points.map((p,j)=>{
         const prev=points[j-1];
         if(!p.consecutive||p.y===null||prev.y===null)return null;
         const estimated=p.flash||prev.flash;
         return <line key={p.month} x1={78*j-39} x2={78*j+39} y1={prev.y} y2={p.y} stroke={estimated?amber:color} strokeWidth="2" strokeDasharray={estimated||p.partial||prev.partial?'5 3':undefined}/>;
        })}
       </svg>
       {points.map(p=>{
        const tone=p.flash?amber:color;
        const note=p.flash?'速報':p.partial?'月途中':'';
        const title=[name,p.month,p.label,note].join(' ').trim();
        return <button key={p.month} type="button" aria-label={title} title={title} aria-pressed={p.active} onClick={()=>choose(p.month)}
         className={'relative flex min-w-0 flex-1 flex-col items-center rounded-lg text-xs hover:bg-slate-100/50 focus-visible:outline-offset-[-2px] '+(p.active?'bg-slate-200/40 font-bold':'')} style={{color:tone}}>
         <span className="whitespace-nowrap leading-6">{p.compact}</span>
         <span className="relative h-[72px]">{p.y!==null&&<span className="absolute left-0 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2" style={{top:p.y,borderColor:tone,background:p.active||p.flash?tone:'white'}}/>}</span>
         <span className="py-1">{p.month.replace('-','/')}<br/>{note}</span>
        </button>;
       })}
      </div>
     </div>
    </div>;
   })}
  </div>
 </div>;
}
