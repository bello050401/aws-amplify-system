'use client';
import {useRef,useState} from 'react';
import type {OfficeTask} from './model';
export function OfficeMail({task,ready,send}:{task:OfficeTask;ready:boolean;send:(action:string,fields:Record<string,unknown>)=>Promise<boolean>}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [to,setTo]=useState(''),[subject,setSubject]=useState(''),[body,setBody]=useState(task.result??'');
 const [preview,setPreview]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const fields={to,subject,body,id:task.id,updatedAt:task.updatedAt};
 async function review(){
  setBusy(true);setError('');
  try{
   const r=await fetch('/api/office',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...fields,requestId:crypto.randomUUID(),action:'mailPreview'})});
   const v=await r.json();if(!r.ok||!v.preview)throw Error(v.error||'確認できませんでした');
   setPreview(v.preview);
  }catch(e){setError(e instanceof Error?e.message:'接続を確認してください')}finally{setBusy(false)}
 }
 if(task.mailState)return <p>{task.mailState}</p>;
 return <><button onClick={()=>{setPreview('');setError('');dialog.current?.showModal()}}>メールを作成</button>
 <dialog className="manual-dialog office-mail" ref={dialog} onCancel={e=>{if(busy)e.preventDefault()}}>
 <h2>{preview?'送信前の最終確認':'メールを作成'}</h2>
 <p>送信元　bello050401@gmail.com</p>
 {task.manualSnapshot&&<p style={{whiteSpace:'pre-wrap'}}>担当のルール　{task.manualSnapshot}</p>}
 {preview?<><p>宛先　<b>{to}</b></p><p>件名　{subject}</p><pre>{body}</pre></>:<>
 <label>宛先<input type="email" value={to} disabled={busy} onChange={e=>setTo(e.target.value)}/></label>
 <label>件名<input value={subject} maxLength={120} disabled={busy} onChange={e=>setSubject(e.target.value)}/></label>
 <label>本文<textarea rows={9} value={body} disabled={busy} onChange={e=>setBody(e.target.value)} maxLength={8000}/></label></>}
 {!ready&&<p role="alert">送信用Gmailの接続を確認してください。下書きの確認まで利用できます。</p>}
 {error&&<p role="alert">{error}</p>}
 <footer><button disabled={busy} onClick={()=>dialog.current?.close()}>閉じる</button>
 {preview?<><button disabled={busy} onClick={()=>setPreview('')}>修正</button>
 <button className="office-primary" disabled={!ready||busy} onClick={async()=>{
 setBusy(true);const ok=await send('mailSend',{...fields,preview,confirm:true});setBusy(false);
 if(ok)dialog.current?.close();else setError('送信受付を確認できません。再送せず、タスクと送信済みを確認してください。')
 }}>この内容を承認して送信</button></>:<button className="office-primary" disabled={busy||!to||!body||!subject} onClick={review}>送信内容を確認</button>}</footer>
 </dialog></>
}
