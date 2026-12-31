'use client';
import {useState,useEffect} from 'react';
type Sale={id:string;name:string;origin:string;order:string;product?:string;remaining:number|null;retry:boolean;rows:{channel:string;state:string;message:string;externalId:string}[]};
const label:Record<string,string>={BASE:'BASE',MERCARI_SHOPS:'メルカリShops',YAHOO:'ヤフオク'};
export default function Guard(){
 const [sales,setSales]=useState<Sale[]>([]),[notice,setNotice]=useState('照合中…'),[busy,setBusy]=useState(false);
 async function load(){
  try{
   const r=await fetch('/api/sale-candidates?view=ec-guard',{cache:'no-store'});
   if(!r.ok)throw Error();
   const data=await r.json();
   setSales(data.sales);setNotice(data.sales.length?'':'対象の受注がありません。');
  }catch{setSales([]);setNotice('管理者ログインと受注情報を確認してください。');}
 }
 useEffect(()=>{void load()},[]);
 async function retry(id:string){
  setBusy(true);
  try{
   const r=await fetch('/api/sale-candidates',{method:'POST',headers:{'Content-Type':'application/json','x-bello-sale-candidates':'1'},body:JSON.stringify({action:'automation-retry',id})});
   if(!r.ok||!(await r.json()).ok)throw Error();
   await load();setNotice('再確認を受け付けました。更新して処理結果を確認してください。');
  }catch{setSales([]);setNotice('受付結果は未確認です。更新して確認してください。');}finally{setBusy(false)}
 }
 return <main className="mx-auto h-full max-w-3xl overflow-y-auto p-5 text-slate-800">
  <h1 className="text-xl font-bold">他販路の停止・残数確認</h1>
  <p className="my-3 text-sm">直近の売却登録を表示します。売却元は保護されます。停止・数量の再確認は注文単位で行います。</p>
  <button disabled={busy} className="rounded border px-4 py-2" onClick={()=>void load()}>更新</button>
  <p role="status">{notice}</p>
  {sales.map(s=><section key={s.id} className="my-4 rounded-xl border bg-white p-4">
   <strong>{s.name}</strong><p className="my-2 text-sm">注文 {s.order}　eコンビニ {s.product??'未照合'}　残数 {s.remaining??'未確認'}</p>
   <p className="rounded bg-emerald-50 p-2 font-bold text-emerald-800">保護中　{label[s.origin]}</p>
   {s.rows.map(r=><div key={r.channel} className="border-b py-3 text-sm"><b>{label[r.channel]}　{r.externalId}　{r.state==='DONE'?'確認済み':r.state==='READY'?'待機中':'要確認'}</b><p>{r.message}</p></div>)}
   {!s.rows.length&&<p className="py-2">他販路の処理記録なし</p>}
   {s.retry&&<button disabled={busy} onClick={()=>void retry(s.id)} className="mt-3 rounded bg-emerald-800 px-4 py-3 text-white">この注文の他販路を再確認・処理</button>}
  </section>)}
 </main>
}
