import type {OfficeAgent,OfficeTask} from './model';
import {representativeTask,statusLabel} from './model';
export function OfficeRoom({agents,tasks,paused,select}:{agents:OfficeAgent[];tasks:OfficeTask[];paused:boolean;select:(id:OfficeAgent['id'])=>void}){
 return <div className="office-room" aria-label="BELLOのオフィス。担当を選んで相談できます">
  <div className="office-window"><span/><span/><span/><span/></div><div className="office-wall-sign">BELLO <small>WORK & LIVING</small></div>
  <div className="office-shelf" aria-hidden="true"><i/><i/><i/><i/><i/></div><div className="office-plant" aria-hidden="true">🌿</div>
  <div className="office-desks">{agents.map((agent,index)=>{const task=representativeTask(tasks,agent.id);return <button key={agent.id} className={'office-seat office-seat-'+index} onClick={()=>select(agent.id)} aria-label={agent.name+'に依頼する'}>
   <span className="office-bubble">{paused?'一時停止中':task?statusLabel[task.status]:'いつでもどうぞ'}</span>
   <svg viewBox="0 0 170 150" role="img" aria-label={agent.name+'の席'}><ellipse cx="85" cy="137" rx="73" ry="10" fill="#456453" opacity=".13"/><rect x="49" y="63" width="70" height="57" rx="18" fill={['#6d8274','#ad8665','#788e9f'][index]}/><path d="M60 60 Q85 40 110 60 L113 95 H57Z" fill={['#b0c6b0','#e2b88f','#afc7d3'][index]}/><circle cx="85" cy="44" r="25" fill="#edceb0"/><path d="M60 43 Q57 13 87 16 Q114 16 111 43 L100 29 Q82 40 62 35" fill={['#4d5241','#665546','#544a45'][index]}/><circle cx="77" cy="44" r="2" fill="#4c443a"/><circle cx="94" cy="44" r="2" fill="#4c443a"/><path d="M80 54 Q86 59 92 54" stroke="#a5755a" strokeWidth="2" fill="none"/><path d="M26 97 L135 97 L149 116 L13 116Z" fill="#d5b28b"/><path d="M21 116V140 M140 116V140" stroke="#9b7859" strokeWidth="7"/><rect x="57" y="78" width="58" height="33" rx="4" fill="#50665e"/><path d="M53 110H119" stroke="#c2d0c4" strokeWidth="4"/><circle cx="86" cy="94" r="4" fill="#d0d9cb"/><rect x="28" y="96" width="14" height="12" rx="3" fill="#f6f0df"/>{agent.id==='listing'&&<rect x="121" y="91" width="15" height="15" rx="2" fill="#a29079"/>}</svg>
   <strong>{agent.avatar && <span aria-hidden="true">{agent.avatar.slice(0,8)} </span>}{agent.name}</strong><span className="office-seat-work">{task?.text??'新しい仕事を待っています'}</span>
  </button>;})}</div><div className="office-rug" aria-hidden="true"/><span className="office-room-caption">ひとつの部屋で、一緒に仕事を。</span>
 </div>;
}
