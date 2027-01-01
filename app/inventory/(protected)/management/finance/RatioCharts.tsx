import {useEffect,useRef} from 'react';
import type {Closing} from '@/lib/finance/closing';
import {series,percent,explanation,type RatioForecast} from '@/lib/finance/ratios';

export function RatioCharts({closings,selected,select,forecast}:{closings:Closing[],selected:Closing,select:(month:string)=>void,forecast?:RatioForecast}){
 const section=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  section.current?.querySelectorAll<HTMLElement>('[aria-pressed=true]').forEach(el=>{
   const box=el.parentElement?.parentElement;
   if(box)box.scrollLeft=el.offsetLeft+el.offsetWidth/2-box.clientWidth/2;
  });
 },[selected.month,closings.length,!!forecast]);
 return <div ref={section} className="mt-6 border-t pt-5">
  <h5 className="font-bold">財務比率の月別推移</h5>
  <p className="mt-1 text-xs text-slate-600">{selected.asOf} 時点 · {forecast?"速報予測（過去月は帳簿値） · ":""}月を選ぶと、上の貸借対照表も切り替わります。</p>
  <div className="mt-3 grid gap-3 xl:grid-cols-3">
   {series(closings,selected.month,forecast).map(({name,formula,point,points,delta,color})=>
    <div key={name} className="min-w-0 rounded-xl border p-3 tabular-nums">
     <div className="flex items-center justify-between gap-1"><strong style={{color}}>{name}</strong><span className="text-xs text-slate-600">{delta}</span></div>
     <div className="my-2 text-2xl font-bold">{percent(point.value)}</div>
     <p className="text-xs text-slate-600">{formula}</p>
     <p className="mt-1 text-xs text-slate-500">{point.value===null?'算出不可':point.n?.toLocaleString('ja-JP')+'円 ÷ '+point.d?.toLocaleString('ja-JP')+'円'}</p>
     <div className="mt-3 overflow-x-auto">
      <div className="relative flex" style={{minWidth:points.length*68}}>
       <svg aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-6 h-[72px] w-full" viewBox={'0 0 '+points.length*68+' 72'} preserveAspectRatio="none">
        {[13,36,59].map(y=><line key={y} x1="0" x2="100%" y1={y} y2={y} stroke="#e2e8f0"/>)}
        {points.map((p,j)=>p.consecutive&&p.y!==null&&points[j-1].y!==null?<line key={p.month} x1={68*j-34} x2={68*j+34} y1={points[j-1].y!} y2={p.y} stroke={color} strokeWidth="2" strokeDasharray={p.partial||p.forecast?'4 3':undefined}/>:null)}
       </svg>
       {points.map(p=><button type="button" key={p.month} aria-label={name+' '+p.month+' '+percent(p.value)+(p.forecast?' 速報予測':'')} aria-pressed={p.active} onClick={()=>select(p.month)}
        className={'relative flex flex-1 flex-col items-center rounded-lg text-xs hover:bg-slate-100/50 '+(p.active?'bg-slate-200/40 font-bold':'')} style={{color}}>
        <span className="leading-6">{percent(p.value)}</span>
        <span className="relative h-[72px]">{p.y!==null&&<span className="absolute left-0 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2" style={{top:p.y,borderColor:color,background:p.active?color:'white'}}/>}</span>
        <span className="py-1">{p.month.replace('-','/')}<br/>{p.forecast?'速報予測':p.confirmed?p.confirmed.label+'確定':p.partial?'月途中':''}</span>
       </button>)}
      </div>
     </div>
    </div>)}
  </div>
  <p className="mt-3 text-xs leading-5 text-slate-500">グラフの縦軸は指標ごとに異なります。{explanation}</p>
 </div>;
}
