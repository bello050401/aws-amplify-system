import {Name} from './Connections';
import {useEffect,useRef,useState} from 'react';
import {Studio,Friend} from './Studio';
import type {OfficeAgent,OfficeTask} from './model';
import {representativeTask,statusLabel} from './model';
export function OfficeRoom({agents,tasks,paused,select,selected}:{selected?:OfficeAgent["id"]|null;agents:OfficeAgent[];tasks:OfficeTask[];paused:boolean;select:(id:OfficeAgent['id'])=>void}){
 const prior=useRef(tasks);
 const [done,setDone]=useState<string[]>([]);
 useEffect(()=>{
  const active=new Set(prior.current.filter(t=>t.status==='running'||t.status==='queued').map(t=>t.id));
  prior.current=tasks;
  const finished=tasks.filter(t=>active.has(t.id)&&t.status==='completed').map(t=>t.agent);
  if(finished.length)setDone(finished);
 },[tasks]);
 useEffect(()=>{if(done.length){const timer=setTimeout(()=>setDone([]),1700);return ()=>clearTimeout(timer)}},[done]);
 return <div className="office-room" aria-label="BELLOのオフィス。担当を選んで相談できます">
  <Studio/>
  <div className="office-desks">{agents.map((agent,index)=>{const running=tasks.find(t=>t.agent===agent.id&&t.status==='running');
  const task=running??representativeTask(tasks,agent.id);
  const finished=!paused&&!running&&done.includes(agent.id);
  return <button aria-pressed={selected===agent.id} data-motion={paused?'paused':running?'working':finished?'done':task?.status==='queued'?'ready':task&&['waiting_input','waiting_approval','waiting_dependency','failed'].includes(task.status)?'waiting':'idle'} key={agent.id} className={'office-seat office-seat-'+index} onClick={()=>select(agent.id)} aria-label={agent.name+'に依頼する'}>
   <span className="office-bubble">{paused?'一時停止中':finished?'できました！':task&&!['completed','cancelled'].includes(task.status)?statusLabel[task.status]:'いつでもどうぞ'}</span>
   <Friend i={index}/>
   <strong>{agent.avatar && <span aria-hidden="true">{agent.avatar.slice(0,8)} </span>}<Name a={agent}/></strong><span className="office-seat-work">{task&&!['completed','cancelled'].includes(task.status)?task.text:'新しい仕事を待っています'}</span>
  </button>;})}</div>
 </div>;
}
