import {useState,useEffect,useRef} from 'react';
import type {Closing} from '@/lib/finance/closing';
import type {LedgerMonth} from '@/lib/finance/model';
import type {Flash} from '@/lib/finance/flash';
import {capitalSeries,capitalModes,capitalNote,type CapitalMode} from '@/lib/finance/capital';
const yen=(n:number|null)=>n===null?'—':Math.round(n).toLocaleString('ja-JP')+'円';
export function CapitalCharts({closings,selected,ledger,forecast,select}:{closings:Closing[],selected:string,ledger:LedgerMonth[],forecast?:Flash,select:(month:string)=>void}){
 const [mode,setMode]=useState<CapitalMode>('fiscal');
 const charts=capitalSeries(closings,selected,ledger,mode,forecast),current=charts[0].point;
 const container=useRef<HTMLElement>(null);
 useEffect(()=>{
  container.current?.querySelectorAll<HTMLElement>('[data-capital-month][aria-pressed=true]').forEach(el=>{
   const box=el.parentElement?.parentElement;
   if(box)box.scrollLeft=el.offsetLeft+el.offsetWidth/2-box.clientWidth/2;
  });
 },[selected,closings.length]);
 if(!current)return null;
 return <section ref={container} className="mt-5 space-y-3 border-t pt-4">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <h5 className="font-bold">営業運転資金の月別推移</h5>
   <div className="flex rounded-lg bg-slate-100 p-1 text-sm">{capitalModes.map(([key,label])=>
    <button type="button" key={key} aria-pressed={mode===key} onClick={()=>setMode(key)} className={'rounded-md px-2 py-2 '+(mode===key?'bg-teal-900 font-bold text-white':'text-slate-700')}>{label}</button>)}</div>
  </div>
  <p className="text-sm text-slate-600" aria-live="polite">{current.caption} {current.provisional&&<b className="text-amber-800">速報予測</b>}</p>
  <div className="grid gap-3 lg:grid-cols-2">{charts.map(({name,color,point,points,money})=>
   <div key={name} className="min-w-0 rounded-xl border p-4 tabular-nums">
    <strong style={{color}}>{name}</strong>
    <div className="mt-1 text-2xl font-bold">{money&&point.amount!==null?yen(point.amount):point.text}</div>
    <p className="mt-1 text-xs text-slate-600">{money?'売上債権 ＋ 棚卸資産 − 仕入債務':(mode==='month'?'単月売上 ':'平均月商 ')+yen(point.average)}</p>
    <div className="mt-4 overflow-x-auto"><div className="relative flex" style={{minWidth:points.length*100}}>
     <svg aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-6 h-[72px] w-full" viewBox={'0 0 '+points.length*100+' 72'} preserveAspectRatio="none">
      {[12,36,60].map(y=><line key={y} x1="0" x2="100%" y1={y} y2={y} stroke="#e2e8f0"/>)}
      {points.map((p,j)=>p.consecutive&&p.y!==null&&points[j-1].y!==null?<line key={p.month} x1={100*j-50} x2={100*j+50} y1={points[j-1].y!} y2={p.y} stroke={color} strokeWidth={2} strokeDasharray={p.provisional?'4 3':undefined}/>:null)}
     </svg>
     {points.map(p=><button type="button" key={p.month} data-capital-month={p.month} aria-pressed={p.active} aria-label={name+' '+p.month+' '+p.text} onClick={()=>select(p.month)}
      className={'relative flex flex-1 flex-col items-center rounded-lg text-xs hover:bg-slate-100/50 '+(p.active?'bg-slate-200/40 font-bold':'')} style={{color:p.provisional?'#92400e':color}}>
      <span className="leading-6">{p.text}</span><span className="relative h-[72px]">{p.y!==null&&<span className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current" style={{top:p.y}}/>}</span>
      <span className="py-1">{p.month.replace('-','/')}{p.confirmed&&<><br/>{p.confirmed}確定</>}{p.provisional&&<><br/>速報含む</>}</span>
     </button>)}
    </div></div>
   </div>)}</div>
  {current.amount!==null&&<div className="flex flex-wrap gap-x-5 gap-y-1 text-sm tabular-nums"><span>売上債権 {yen(current.receivables)}</span><span>棚卸資産 {yen(current.inventory)}</span><span>仕入債務 {yen(current.payable)}</span></div>}
  <details className="text-xs leading-6 text-slate-600"><summary className="cursor-pointer">営業運転資金の計算方法</summary>{capitalNote} 速報は売上差額を売上債権に加算し、原価差額を在庫から控除します。単月売上が取得できない場合や月商がゼロ以下の場合は倍率を表示しません。</details>
 </section>;
}
