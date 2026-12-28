import {secretaryId} from '../../lib/office/secretary';
import {Name} from './Connections';
import {useEffect,useRef,useState} from 'react';
import {Studio,Friend} from './Studio';
import type {OfficeAgent,OfficeTask} from './model';
import {representativeTask,statusLabel} from './model';
export function brief(a:OfficeAgent){
 if(a.name==='広告管理担当')return '広告効果の分析・改善提案';
 if(a.id===secretaryId)return '予定・依頼の整理と文案作成';
 if(a.id==='dev')return '機能追加・不具合修正';
 if(a.id==='analysis')return '売上・利益・資金の分析';
 if(a.id==='listing')return '出品原稿・価格の提案';
 const skills=a.profile?.skills??'';
 if(a.name==='売却処理担当'||skills.startsWith('受注・入金・売却登録'))return '受注・入金・出品停止の確認';
 if(a.name==='仕入れ担当'||skills.startsWith('仕入れ候補の比較'))return '仕入れ候補・落札原価の確認';
 if(a.name==='在庫管理担当'||skills.startsWith('ZAICOと自社在庫'))return 'ZAICOとの在庫照合';
 return skills.slice(0,28)||'個別の相談・下書き';
}
export function departments(agents:OfficeAgent[]){
 return ['開発部門','経営部門','販売管理部門','広告管理部門','その他','大原直属'].map((name,i)=>({name,members:agents.filter(a=>{
  if(a.id===secretaryId)return i===5;
  if(a.name==='広告管理担当')return i===3;
  if(a.id==='dev')return i===0;
  if(a.id==='analysis')return i===1;
  const sales=a.id==='listing'||/^(売却処理|仕入れ|在庫管理)担当$/.test(a.name)||/^(受注・入金・売却登録|仕入れ候補の比較|ZAICOと自社在庫)/.test(a.profile?.skills??'');
  return sales?i===2:i===4;
 })})).filter(group=>group.members.length);
}
export function OfficeRoom({openReport,viewer,seen,agents,tasks,paused,select,selected}:{openReport:(id:string)=>void;viewer:string;seen:Record<string,string>;selected?:OfficeAgent["id"]|null;agents:OfficeAgent[];tasks:OfficeTask[];paused:boolean;select:(id:OfficeAgent['id'])=>void}){
 const prior=useRef(tasks);
 const [done,setDone]=useState<string[]>([]);
 useEffect(()=>{
  const active=new Set(prior.current.filter(t=>t.status==='running'||t.status==='queued').map(t=>t.id));
  prior.current=tasks;
  const finished=tasks.filter(t=>active.has(t.id)&&t.status==='completed').map(t=>t.agent);
  if(finished.length)setDone(finished);
 },[tasks]);
 useEffect(()=>{if(done.length){const timer=setTimeout(()=>setDone([]),1700);return ()=>clearTimeout(timer)}},[done]);
 return <div className="office-room floor" aria-label="BELLOのオフィス。担当を選んで相談できます">
  <Studio/>
  <div className="office-desks">{departments(agents).map(({name,members})=><section className={'desk-zone'+(members.length>1||name==='大原直属'?' wide':'')} key={name}><h3>{name}</h3><div>{members.map(agent=>{const index=agents.indexOf(agent)%3;const running=tasks.find(t=>t.agent===agent.id&&t.status==='running');
  const task=running??representativeTask(tasks,agent.id);
  const finished=!paused&&!running&&done.includes(agent.id);
  const reports=tasks.filter(t=>{
   if(t.agent!==agent.id||!['completed','failed','waiting_input','waiting_approval'].includes(t.status)||t.status==='completed'&&!t.result?.trim())return false
   const key='bello:report:'+viewer+':'+t.id
   try{return (seen[key]??localStorage.getItem(key))!==t.updatedAt}catch{return seen[key]!==t.updatedAt}
  }).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))
  const latest=reports[0]
  const notice=latest?.status==='completed'||latest?.status==='waiting_input'&&latest.result?.trim()?'報告あり':'要確認'
  return <div className="seat-wrap" key={agent.id}>
   {latest&&<button type="button" className={'report-tag '+latest.status} aria-label={agent.name+'の'+notice+' '+reports.length+'件'} onClick={()=>openReport(latest.id)}>{notice} {reports.length}件</button>}
   <button aria-pressed={selected===agent.id} data-motion={paused?'paused':running?'working':finished?'done':task?.status==='queued'?'ready':task&&['waiting_input','waiting_approval','waiting_dependency','failed'].includes(task.status)?'waiting':'idle'} key={agent.id} className={'office-seat office-seat-'+index} onClick={()=>select(agent.id)} aria-label={agent.name+'に依頼する'}>
   <span style={latest?{visibility:"hidden"}:undefined} className="office-bubble">{paused?'一時停止中':finished?'できました！':task&&!['completed','cancelled'].includes(task.status)?statusLabel[task.status]:'いつでもどうぞ'}</span>
   <Friend i={index} variant={agents.indexOf(agent)>=3?1:0}/>
   <strong>{agent.avatar && <span aria-hidden="true">{agent.avatar.slice(0,8)} </span>}<Name a={agent}/></strong><span className="office-duty">{brief(agent)}</span><span className="office-seat-work">{task&&!['completed','cancelled'].includes(task.status)?task.text:'新しい仕事を待っています'}</span>
  </button></div>;})}</div></section>)}</div>
 </div>;
}
