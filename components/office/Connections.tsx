import {useState} from 'react';
import type {OfficeAgent,OfficeData} from './model';
export function label(a:OfficeAgent){
 const c=a.connection;
 return c?'【'+c.name+'AI'+c.state+'】':'';
}
export function Name({a}:{a:OfficeAgent}){
 return <>{a.name}{a.connection&&<span className="device-tag" data-state={a.connection.state}>{label(a)}</span>}</>;
}
export function Connections({data,send}:{data:OfficeData;send:(action:string,fields:Record<string,unknown>)=>Promise<boolean>}){
 const [code,setCode]=useState('');
 if(!data.choices)return null;
 return <details className="office-devices"><summary>自分のAI接続 {data.role==='ADMIN'?'・担当AIへの割り当て':''}　受信箱 {data.inbox?.length}件</summary>
 <p>ChatGPT（Codex）／ Claudeは接続未対応。会社APIへの自動切替なし。</p>
 {data.agents.map(a=><p key={a.id}><Name a={a}/>　{a.connection?.device} {a.connection?.last?new Date(a.connection.last).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})+' JST':''}　待機 {a.connection?.count??data.tasks.filter(t=>t.agent===a.id&&t.status==='queued').length}件 {a.connection?.device&&!a.connection.auto?'自動実行不可・本人回答のみ':''}</p>)}
 {data.registered&&data.role!=='VIEWER'?<form onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget),id=crypto.randomUUID();if(await send('pair',{code:id,agents:f.getAll('agent'),scope:f.get('scope')}))setCode(id)}}>
 {data.agents.filter(a=>a.id==='dev'?data.canDev:data.role==='ADMIN'||a.id==='listing').map(a=><label key={a.id}><input type="checkbox" name="agent" value={a.id}/>{a.name}（{a.id==='dev'?'分離環境での開発':'社内資料・下書き'}）</label>)}
 <select name="scope" aria-label="依頼者範囲"><option value="self">本人のみ</option><option value="team">権限のある社員</option></select>
 <button>端末登録コードを発行</button>{code&&<output>5分間・1回限り {code}</output>}</form>:<p>登録には社員台帳との照合と編集権限が必要です。</p>}
 {data.choices.map(d=><p key={d.id}>{d.name}／{d.device}
 {data.role==='ADMIN'&&d.agents.filter(a=>a!=='dev').map(a=><button key={a} onClick={()=>void send('assign',{connection:d.id,version:data.version,agent:a})}>{data.agents.find(x=>x.id===a)?.name}に割り当て</button>)}
 {d.canRevoke&&<button onClick={()=>{if(confirm(d.device+' を失効しますか？'))void send('revoke',{connection:d.id})}}>失効</button>}</p>)}
 {data.inbox?.map(t=><form key={t.id} onSubmit={e=>{e.preventDefault();void send('manualResult',{id:t.id,updatedAt:t.updatedAt,text:new FormData(e.currentTarget).get('answer')})}}><p>{t.text}</p><p>マニュアル　{t.manual}</p><textarea required name="answer" aria-label="本人回答"/><button>承認に回す</button></form>)}
 {data.role==='ADMIN'&&data.tasks.filter(t=>t.status==='queued'&&t.delivery&&data.routes?.[t.agent]?.version!==t.delivery.version).map(t=><button key={t.id} onClick={()=>{if(confirm(t.text+' を現在の担当に変更しますか？'))void send('reroute',{id:t.id,updatedAt:t.updatedAt,connection:data.routes?.[t.agent]?.id,confirm:true})}}>{t.text.slice(0,30)} → {data.agents.find(a=>a.id===t.agent)?.connection?.name}へ再割り当て</button>)}
 </details>
}