import {useState} from 'react';
import type {Closing} from '@/lib/finance/closing';
import type {LedgerMonth} from '@/lib/finance/model';
import type {Flash} from '@/lib/finance/flash';
import {debtSeries,debtModes,debtNote,type DebtMode} from '@/lib/finance/debt';

const yen=(n:number)=>Math.round(n).toLocaleString('ja-JP')+'円';
export function DebtCharts({closings,selected,ledger,reports,select}:{closings:Closing[],selected:string,ledger:LedgerMonth[],reports:Flash[],select:(month:string)=>void}){
 const [mode,setMode]=useState<DebtMode>('fiscal');
 const charts=debtSeries(closings,selected,ledger,reports,mode),current=charts[0].point;
 if(!current)return null;
 return <section className="mt-5 space-y-3 border-t pt-4">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <h5 className="font-bold">借入金の返済能力</h5>
   <div className="flex rounded-lg bg-slate-100 p-1 text-sm">{debtModes.map(([key,label])=>
    <button type="button" key={key} aria-pressed={mode===key} onClick={()=>setMode(key)} className={'rounded-md px-3 py-2 '+(mode===key?'bg-teal-900 font-bold text-white':'text-slate-700')}>{label}</button>)}</div>
  </div>
  <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600" aria-live="polite">
   <span>{current.caption}</span>
   {current.annual!==null&&<b>年間返済原資 {yen(current.annual)}</b>}
   {current.provisional&&<span className="rounded bg-amber-100 px-2 py-1 text-xs text-amber-900">速報含む</span>}
   {current.annual!==null&&current.missingDep&&<span className="text-xs">未取得の減価償却費は加算せず</span>}
  </div>
  <div className="grid gap-3 lg:grid-cols-2">{charts.map(({name,color,point,points,formula})=>
   <div key={name} className="min-w-0 rounded-xl border p-4 tabular-nums">
    <strong style={{color}}>{name}</strong>
    <div className="mt-1 text-2xl font-bold">{point.text}</div>
    <p className="mt-1 text-xs text-slate-600">{formula}　{point.n===null?'未取得':yen(point.n)}</p>
    <div className="mt-4 overflow-x-auto"><div className="relative flex" style={{minWidth:points.length*86}}>
     <svg aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-6 h-[72px] w-full" viewBox={'0 0 '+points.length*86+' 72'} preserveAspectRatio="none">
      {[12,36,60].map(y=><line key={y} x1="0" x2="100%" y1={y} y2={y} stroke="#e2e8f0"/>)}
      {points.map((p,j)=>p.consecutive&&p.y!==null&&points[j-1].y!==null?<line key={p.month} x1={86*j-43} x2={86*j+43} y1={points[j-1].y!} y2={p.y} stroke={color} strokeWidth={2} strokeDasharray={p.provisional?'4 3':undefined}/>:null)}
     </svg>
     {points.map(p=><button type="button" key={p.month} aria-pressed={p.active} aria-label={name+' '+p.month+' '+p.text} onClick={()=>select(p.month)}
      className={'relative flex flex-1 flex-col items-center rounded-lg text-xs hover:bg-slate-100/50 '+(p.active?'bg-slate-200/40 font-bold':'')} style={{color:p.provisional?'#92400e':color}}>
      <span className="leading-6">{p.text}</span><span className="relative h-[72px]">{p.y!==null&&<span className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current" style={{top:p.y}}/>}</span>
      <span className="py-1">{p.month.replace('-','/')}{p.provisional&&<><br/>速報含む</>}</span>
     </button>)}
    </div></div>
   </div>)}</div>
  <details className="text-xs leading-6 text-slate-600"><summary className="cursor-pointer">債務償還年数の計算方法</summary>
   <p>借入金または実質借入金 ÷ 年間返済原資。{debtNote}</p>
   {current.annual!==null&&<p>営業利益 {yen(current.operating)} ／ 減価償却費の加算額 {yen(current.dep)} ／ 現預金 {current.cash===null?'未取得':yen(current.cash)}</p>}
   <p>返済原資がゼロ以下の月は年数を表示しません。速報月は営業利益の中心値を使用します。</p>
  </details>
 </section>;
}
