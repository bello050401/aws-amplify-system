"use client";
import {useRef,useState} from 'react';
import type {WholesaleResumeList} from '@/lib/listing/wholesaleResume';

type Props={initialData:WholesaleResumeList|null;loadData():Promise<WholesaleResumeList>};
export function WholesalePendingReceipts({initialData,loadData}:Props){
 const [data,setData]=useState(initialData),[busy,setBusy]=useState(false),[error,setError]=useState('');const guard=useRef(false);
 async function reload(){if(guard.current)return;guard.current=true;setBusy(true);setError('');try{setData(await loadData());}catch{setError('以前の保留記録を取得できませんでした。再読み込みしてください。');}finally{guard.current=false;setBusy(false);}}
 const button='rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium disabled:opacity-50';
 return <section aria-label="以前の業販保留記録" className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-bold">以前の業販保留記録</h2><button className={button} disabled={busy} onClick={()=>void reload()}>保留記録を再読み込み</button></div><p className="my-3 text-sm">以前の販売停止・EC数量反映の受付を履歴として保持しています。外部販売先への停止・削除・数量更新は再開しません。新しい業販処理はBELLO在庫内だけを更新します。</p>
 {(!data||error)&&<p role="alert">{error||'以前の保留記録を取得できませんでした。再読み込みしてください。'}</p>}
 {data?.hasMore&&<p role="status">表示件数の上限に達しています。</p>}
 {data&&!data.items.length&&<p className="text-sm">以前の保留記録はありません。</p>}
 {data?.items.map(item=><article key={item.key} className="my-3 rounded-lg border border-amber-200 bg-white p-3"><h3 className="font-semibold">{item.name}</h3><p className="text-sm">{item.displayId} · 業者間 {item.quantity}点</p><ul className="my-2 text-sm">{item.channels.map(channel=><li key={channel.channel}>{channel.channel}：{channel.state}</li>)}</ul><p className="text-sm">旧処理の履歴です。外部処理は再開しません。</p></article>)}
 </section>;
}
