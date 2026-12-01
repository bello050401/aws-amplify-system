"use client";
import {useRef,useState} from 'react';
import type {WholesaleResumeList,WholesaleResumeResult} from '@/lib/listing/wholesaleResume';

type Props={initialData:WholesaleResumeList|null;loadData():Promise<WholesaleResumeList>;resume(key:string):Promise<WholesaleResumeResult>};
export function WholesalePendingReceipts({initialData,loadData,resume}:Props){
 const [data,setData]=useState(initialData),[busy,setBusy]=useState(''),[messages,setMessages]=useState<Record<string,string>>({}),[error,setError]=useState('');const guard=useRef(false);
 async function reload(){if(guard.current)return;guard.current=true;setBusy('reload');setError('');try{setData(await loadData());}catch{setError('保留中の受付を取得できませんでした。再読み込みしてください。');}finally{guard.current=false;setBusy('');}}
 async function reconcile(key:string){if(guard.current)return;guard.current=true;setBusy(key);setError('');try{const response=await resume(key);setMessages(current=>({...current,[key]:response.result.message??(response.result.status==='saved'||response.result.status==='already'?'元の受付の業者間確定を確認しました。':'この受付は保留中です。販売先の認証・処理結果を確認してください。')}));if(response.result.status!=='unknown')setData(current=>current?{...current,items:current.items.filter(item=>item.key!==key)}:current);else {try{setData(await loadData());}catch{setError('最新の受付状態を取得できませんでした。表示中の状態は前回の取得結果です。');}}}catch{setMessages(current=>({...current,[key]:'結果を確認できません。同じ受付から再確認してください。'}));}finally{guard.current=false;setBusy('');}}
 const button='rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium disabled:opacity-50';
 return <section aria-label="前回の業販受付" className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-bold">前回の業販受付</h2><button className={button} disabled={!!busy} onClick={()=>void reload()}>保留中の受付を再読み込み</button></div><p className="my-3 text-sm">端末を変えた場合も、サーバーに保存された元の受付から商品ごとに続行できます。停止済みの販売先は結果を照合し、未送信の販売停止は前回確定した内容で続行します。</p>
 {(!data||error)&&<p role="alert">{error||'保留中の受付を取得できませんでした。再読み込みしてください。'}</p>}
 {data?.hasMore&&<p role="status">表示件数の上限に達しました。表示中の受付を確認してから再読み込みしてください。</p>}
 {data&&!data.items.length&&<p className="text-sm">保留中の受付はありません。</p>}
 {data?.items.map(item=><article key={item.key} className="my-3 rounded-lg border border-amber-200 bg-white p-3"><h3 className="font-semibold">{item.name}</h3><p className="text-sm">{item.displayId} · 業者間 {item.quantity}点</p><ul className="my-2 text-sm">{item.channels.map(channel=><li key={channel.channel}>{channel.channel}：{channel.state}</li>)}</ul><button className={button} disabled={!!busy} onClick={()=>void reconcile(item.key)}>{busy===item.key?'元の受付を確認中…':'元の受付で再確認'}</button>{messages[item.key]&&<p role="status" className="mt-2 whitespace-pre-wrap text-sm">{messages[item.key]}</p>}</article>)}
 {Object.entries(messages).filter(([key])=>!data?.items.some(item=>item.key===key)).map(([key,message])=><p key={key} role="status" className="mt-2 text-sm">{message}</p>)}
 </section>;
}
