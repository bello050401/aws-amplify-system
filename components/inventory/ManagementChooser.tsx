import Link from 'next/link';
export type ManagementSection='home'|'sales'|'inventory'|'finance';
const destinations=[
 {key:'sales',label:'売上',description:'売上・粗利益・目標と販売実績を確認',href:'/inventory/sales',symbol:'↗'},
 {key:'inventory',label:'在庫',description:'在庫金額・構成・推移を確認',href:'/inventory/sales?view=inventory',symbol:'▦'},
 {key:'finance',label:'会計',description:'銀行残高・決算・純資産を確認',href:'/inventory/management/finance',symbol:'¥'},
] as const;
export function ManagementChooser({admin,active,variant='cards'}:{admin:boolean;active?:ManagementSection;variant?:'cards'|'navigation'}){
 const navigation=variant==='navigation';
 return <nav aria-label={navigation?'経営分析メニュー':'分析を選ぶ'} className={navigation?'flex gap-1 md:flex-col md:gap-2':'grid max-w-5xl gap-4 md:grid-cols-3'}>
  {navigation&&<Link href="/inventory/management" aria-current={active==='home'?'page':undefined} className={`flex min-h-11 flex-1 items-center justify-center rounded-lg px-3 text-sm md:flex-none md:justify-start ${active==='home'?'bg-slate-900 font-bold text-white':'text-slate-600 hover:bg-slate-100'}`}>一覧</Link>}
  {destinations.map(item=>{
   if(item.key==='finance'&&!admin)return navigation?null:<div key={item.key} className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-5 text-slate-400"><p className="text-lg font-bold">会計</p><p className="mt-2 text-sm">管理者のみ利用できます</p></div>;
   return <Link key={item.key} href={item.href} aria-current={active===item.key?'page':undefined} className={navigation?`flex min-h-11 flex-1 items-center justify-center gap-3 rounded-lg px-3 text-sm md:flex-none md:justify-start ${active===item.key?'bg-teal-100 font-bold text-teal-900':'text-slate-700 hover:bg-slate-100'}`:'group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-teal-500 hover:shadow-md focus-visible:outline-teal-600'}>
    {!navigation&&<span aria-hidden="true" className="mb-5 flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-xl font-bold text-teal-700">{item.symbol}</span>}
    <span className={navigation?'':'flex items-center justify-between text-lg font-bold'}>{item.label}{!navigation&&<span aria-hidden="true" className="text-teal-600">→</span>}</span>
    {!navigation&&<p className="mt-2 text-sm leading-6 text-slate-500">{item.description}</p>}
   </Link>;
  })}
 </nav>;
}
