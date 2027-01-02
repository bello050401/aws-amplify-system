type Card={label:string,value:number,note?:string,highlight?:boolean};
export function StatementCards({items,forecast}:{items:Card[],forecast:boolean}){
 return <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
  {items.map(({label,value,note,highlight},i)=><div key={label} className={'rounded-xl p-3 sm:p-4 '+((items.length===3&&i===2)||highlight||items.length===6&&i===5?'col-span-2 sm:col-span-1 ':'')+(highlight?(forecast?'bg-amber-50':'bg-teal-50'):'bg-slate-50')}>
   <dt className="text-xs font-medium text-slate-600 sm:text-sm">{label}</dt>
   <dd className={'mt-1 text-[clamp(14px,4vw,17px)] tracking-tight font-bold tabular-nums sm:text-xl '+(value<0?'text-red-700':'text-slate-950')}>¥{value.toLocaleString('ja-JP')}</dd>
   {note&&<dd className="mt-1 text-xs leading-5 text-slate-600">{note}</dd>}
  </div>)}
 </dl>;
}
