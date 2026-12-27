import {createHash} from 'node:crypto';
export const ids=['dev','analysis','listing'] as const;
export type Agent=typeof ids[number] | `specialist-${string}`;
export const specialist=(id:unknown):id is `specialist-${string}`=>typeof id==='string'&&/^specialist-[0-9a-f]{16}$/.test(id);
export type Role='ADMIN'|'EDITOR'|'VIEWER';
export type User={owner:string;role:Role};
export type Config={common?:import('./rules').Edition;cooperation?:'off'|'observe'|'active';depth?:number;count?:number;routes?:Partial<Record<Agent,{id:string;version:number}>>;version:number;paused:boolean;dailyCalls:number;agents:{id:Agent;name:string;manager:string;avatar:string;knowledge:string;manualVersion?:number;profile?:import('./rules').Specialty;manual?:string}[]};
export const initial:Config={version:0,paused:false,dailyCalls:0,agents:ids.map((id,i)=>({id,name:['開発担当','経営分析担当','出品担当'][i],avatar:['🧑‍💻','📊','📷'][i],manager:'',knowledge:''}))};
export type Task={privateOwner?:string;responsible?:Agent;acceptedAt?:string;document?:import('./documents').Doc;commonVersion?:number;individualVersion?:number;reply?:string;childId?:string;finalDecision?:import('./team').Decision;decision?:import('./team').Decision;deadline?:number;kind?:string;readOnly?:boolean;sourceEvent?:string;delivery?:{id:string;version:number;name:string;device:string;attempt?:string;config?:number};id:string;agent:Agent;actor:string;role:Role;text:string;at:string;updatedAt:string;inventoryId?:string;parentId?:string;root:string;path:Agent[];progress:string;codex?:boolean;mailState?:string;manualSnapshot?:string;result?:string;error?:string;events:{at:string;text:string}[];status:'queued'|'running'|'waiting_input'|'waiting_approval'|'waiting_dependency'|'completed'|'failed'|'cancelled';tries:number;lease?:string;expires?:number;due:number;modelPending?:boolean;approved?:string;reviewed?:boolean;usage?:number};
export const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
export function check(ok:unknown,msg='操作できません。最新の状態を確認してください。'):asserts ok {if(!ok)throw new OfficeError(msg)}
export class OfficeError extends Error {}
export const allowed=(u:User,id:Agent)=>(specialist(id)||ids.includes(id))&&(u.role==='ADMIN'||(id==='listing'&&u.role==='EDITOR'));
export const visible=(u:User,t:Task)=> (!t.privateOwner||t.privateOwner===u.owner)&&(!specialist(t.agent)||u.owner===t.actor)&&allowed(u,t.agent)&&(u.role==='ADMIN'||(u.owner===t.actor&&t.role==='EDITOR'&&!t.parentId));
export function step(t:Task,status:Task['status'],progress:string,patch:Partial<Task>={}):Task {
 const at=new Date(Math.max(Date.now(),Date.parse(t.updatedAt)+1)).toISOString();
 return {...t,lease:undefined,expires:undefined,...patch,status,updatedAt:at,progress,events:[...t.events,{at,text:progress}].slice(-80)};
}
export function create(u:User,id:string,agent:Agent,text:string,inventoryId?:string,parent?:Task,depth=3):Task {
 check(allowed(u,agent)&&text.trim(),'担当・依頼内容・権限をご確認ください。');
 check(!inventoryId||/^[a-zA-Z0-9-]{8,80}$/.test(inventoryId),'在庫番号を確認してください。');
 check(!parent||(parent.actor===u.owner&&parent.path.length<=depth&&!parent.path.includes(agent)),'循環する依頼や権限の委譲はできません。');
 const at=new Date().toISOString();
 return {id,privateOwner:parent?.privateOwner??(specialist(agent)?u.owner:undefined),actor:u.owner,agent,role:u.role,text,inventoryId,root:parent?.root??id,parentId:parent?.id,path:[...(parent?.path??[]),agent],at,updatedAt:at,status:'queued',tries:0,due:0,progress:'受付済み',events:[{at,text:'受付済み'}]};
}
export function transition(t:Task,u:User,action:string,text:string,version:string,inventoryId?:string){
 check(visible(u,t)&&t.updatedAt===version);
 if(action==='cancel'){check(['queued','running','waiting_input','waiting_approval','waiting_dependency'].includes(t.status));return step(t,'cancelled','停止済み。実行済みの処理は保持します。')}
 if(action==='retry'){check(t.status==='failed'&&!t.modelPending,'結果未確認の処理は再送できません。');return step(t,'queued','再試行を受付',{tries:0,error:undefined,due:0})}
 if(action==='answer'){
  check(t.status==='waiting_input'&&text.trim()&&text.length<=1200);
  const item=inventoryId||text.trim().match(/(?:^|inventory\/)([a-f0-9-]{36})(?:$|\?)/i)?.[1]||t.inventoryId;
  check(!item||/^[a-zA-Z0-9-]{8,80}$/.test(item));
  return step(t,'queued','回答を受領',{...(t.document?{reply:(t.reply??'')+'\n追加回答：'+text}:{text:t.text+'\n追加回答：'+text}),inventoryId:item,approved:undefined,due:0});
 }
 check(t.status==='waiting_approval'&&u.role==='ADMIN'&&['approve','reject'].includes(action));
 return action==='reject'?step(t,'cancelled','却下'):step(t,'completed','内部成果物を承認。外部反映は未実施',{approved:hash(JSON.stringify([t.id,t.updatedAt,t.result]))});
}
export function day(){return new Date(Date.now()+32400000).toISOString().slice(0,10)}
