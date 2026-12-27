import {Studio,Friend} from './Studio';
import type {OfficeAgent,OfficeTask} from './model';
import {representativeTask,statusLabel} from './model';
export function OfficeRoom({agents,tasks,paused,select}:{agents:OfficeAgent[];tasks:OfficeTask[];paused:boolean;select:(id:OfficeAgent['id'])=>void}){
 return <div className="office-room" aria-label="BELLOのオフィス。担当を選んで相談できます">
  <Studio/>
  <div className="office-desks">{agents.map((agent,index)=>{const task=representativeTask(tasks,agent.id);return <button key={agent.id} className={'office-seat office-seat-'+index} onClick={()=>select(agent.id)} aria-label={agent.name+'に依頼する'}>
   <span className="office-bubble">{paused?'一時停止中':task&&!['completed','cancelled'].includes(task.status)?statusLabel[task.status]:'いつでもどうぞ'}</span>
   <Friend i={index}/>
   <strong>{agent.avatar && <span aria-hidden="true">{agent.avatar.slice(0,8)} </span>}{agent.name}</strong><span className="office-seat-work">{task&&!['completed','cancelled'].includes(task.status)?task.text:'新しい仕事を待っています'}</span>
  </button>;})}</div>
 </div>;
}
