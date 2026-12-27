import {secretaryId} from './secretary';
import {decision,assignChild} from './team';
import {defaults} from './rules';
import {readPiece} from './documents';
import {rules} from './rules';
import {randomUUID,verify,createPublicKey} from 'node:crypto';
import {check,hash,allowed,specialist,step,day,type Agent,type Task,type User,type Config} from './model';
import {key,table,config,get,list,put,tx,changes,guardConfig,task,countCall,type Op} from './store';
import {authorize} from './worker';
import {business} from './business';
import {dispatchSaleOffice} from './saleAutomationServer';
export const enabled=()=>process.env.OFFICE_DEVICES==='1';
type Person={name:string;account:string;devKey?:string;automatic?:Agent[];shared?:Agent[]};
export function person(owner:string):Person|undefined{
 const dir=JSON.parse(process.env.OFFICE_DIRECTORY||'{}') as Record<string,Person>;
 const p=dir[owner];
 if(p&&/^[^@\s【】]{1,12}$/u.test(p.name)&&/^[a-f0-9]{64}$/.test(p.account)&&Object.values(dir).filter(x=>x.name===p.name).length===1)return p;
}
type Pair={owner:string;role:User['role'];agents:Agent[];shared:boolean;until:number;version:number};
type Device=Pair&{id:string;device:string;pub:string;account:string;last:number;seq:number;state:string;revoked?:number;active?:string;runs?:Record<string,{id:string;agent:Agent;expires:number}>};
const device=(id:string)=>get<Device>(id,'devices');
const devOwner=(u:User)=>u.role==='ADMIN'&&u.owner===process.env.OFFICE_DEV_OWNER;
function consent(d:Device,a:Agent){
 return !d.revoked&&d.agents.includes(a)&&allowed(d,a)&&(a!=='dev'||devOwner(d)&&person(d.owner)?.devKey===hash(d.pub))&&person(d.owner)?.account===d.account;
}
// Only the designated owner's signed device accepts requests from other admins.
const adminAccess=(d:Device,t:Task)=>t.role==='ADMIN'&&devOwner(d)&&consent(d,'dev')
function automatic(d:Device,t:Task){
 const p=person(d.owner);
 if(specialist(t.agent))return (d.owner===t.actor||adminAccess(d,t))&&d.role==="ADMIN"&&consent(d,"analysis")&&!!p?.automatic?.includes("analysis");
 return p?.automatic?.includes(t.agent)&&(d.owner===t.actor||adminAccess(d,t)||d.shared&&p.shared?.includes(t.agent));
}
export function badge(d:Device|undefined,paused:boolean,now=Date.now()){
 if(!d)return '未設定';
 if(paused||d.revoked)return '停止中';
 if(d.agents.includes('dev')&&!consent(d,'dev')||!person(d.owner)||person(d.owner)?.account!==d.account||d.state==='auth')return '再認証必要';
 if(!d.last)return '確認中';
 if(now-d.last>=90000||d.state==='offline')return 'オフライン';
 return d.state==='ready'?'接続中':d.state==='limit'?'利用上限':d.state==='busy'?'確認中':'環境要確認';
}
export async function present(data:Awaited<ReturnType<typeof import('./store').snapshot>>,u:User){
 const devices=await list<Device>('devices',200);
 const queue=(await Promise.all(devices.filter(d=>!d.revoked&&Object.values(data.routes??{}).some(r=>r?.id===d.id)).map(d=>list<Task>('device#'+d.id,200)))).flat();
 const agents=data.agents.map(a=>{
  const d=devices.find(x=>x.id===data.routes?.[a.id]?.id);
  return {...a,connection:{count:queue.filter(t=>t.agent===a.id&&t.status==='queued').length,name:d?person(d.owner)?.name||'':'' ,state:badge(d,data.paused),device:d?.device,last:d?.last,auto:d&&automatic(d,{agent:a.id,actor:d.owner} as Task)}};
 });
 const choices=devices.filter(d=>!d.revoked&&(d.owner===u.owner||u.role==='ADMIN')).map(d=>({id:d.id,device:d.device,name:person(d.owner)?.name,agents:d.agents,canRevoke:!d.agents.includes('dev')||devOwner(u)}));
 const inbox=[];
 for(const d of devices.filter(d=>d.owner===u.owner&&!d.revoked)){
  for(const e of await list<Task>('device#'+d.id,100)){
   const t=await task(e.id);
   if(t&&t.status==='queued'&&matches(data,d,t)&&!automatic(d,t)&&allowed(u,t.agent)&&!data.paused){
    await authorize(t);
    inbox.push({id:t.id,text:t.text,agent:t.agent,updatedAt:t.updatedAt,manual:rules(data,t.agent).manualSnapshot});
   }
  }
 }
 const tasks=data.tasks.map(t=>{
  if(!t.delivery||t.status!=='queued')return t;
  const r=data.routes?.[t.agent];
  const d=devices.find(x=>x.id===t.delivery!.id);
  const progress=!d||r?.id!==d.id||r.version!==t.delivery.version||d.revoked?'再割り当て待ち':!automatic(d,t)?'本人の受信箱で確認待ち':badge(d,data.paused)==='接続中'?t.delivery.name+'AIの処理待ち':t.delivery.name+'AIの再接続待ち';
  return {...t,progress};
 });
 return {...data,tasks,agents,choices,inbox,canDev:devOwner(u),registered:!!person(u.owner),routes:u.role==='ADMIN'?data.routes:undefined};
}
export async function manage(u:User,b:Record<string,string>,ops:Op[]){
 const c=await config(),v=c.version;
 const id=b.connection;
 if(b.action==='addSpecialist'){
  const ref=c.routes?.analysis,d=ref&&await device(ref.id)
  check(u.role==='ADMIN'&&d&&d.owner===u.owner&&consent(d,'analysis')&&person(u.owner)?.automatic?.includes('analysis')&&!d.active&&!Object.keys(d.runs??{}).length&&badge(d,c.paused)==='接続中','本人の経営分析用接続が空いている時に登録してください。')
  check(c.version===Number(b.version)&&typeof b.name==='string'&&typeof b.skills==='string')
  const name=b.name.trim(),skills=b.skills.trim()
  check(name&&name.length<=24&&skills&&skills.length<=300&&!c.agents.some(a=>a.name===name)&&c.agents.length<15,'名前の重複・専門分野・担当数を確認してください。')
  const agent:Agent=`specialist-${hash(randomUUID()).slice(0,16)}`
  c.agents.push({id:agent,name,avatar:'📝',manager:u.owner,knowledge:skills,profile:{skills,operations:'回答・下書き',inputs:'依頼文',outputs:'回答',scope:'本人のみ',exclude:'更新・外部操作'}})
  c.routes={...c.routes,[agent]:{id:d.id,version:++c.version}}
  ops.push(put('config',c,v||undefined),put(d.id,{...d,agents:[...d.agents,agent],version:d.version+1},d.version,'devices'))
 }else if(b.action==='pair'){
  check(person(u.owner)&&/^[a-f0-9-]{36}$/.test(b.code)&&Array.isArray(b.agents)&&b.agents.length&&b.agents.every(a=>!specialist(a)&&allowed(u,a)&&(a!=='dev'||devOwner(u))),'社員台帳・担当権限を確認してください。');
  ops.push(put(hash(b.code),{...u,agents:b.agents,shared:b.scope==='team',until:Date.now()+300000,version:1},undefined,'pairs'));
 }else{
  check(typeof id==='string');
  const d=await device(id);check(d&&!d.revoked);
  if(b.action==='revoke'){
   check(d.agents.includes('dev')?devOwner(u):u.role==='ADMIN'||d.owner===u.owner);
   ops.push(put(id,{...d,revoked:Date.now(),version:d.version+1},d.version,'devices'));
  }else{
   const a=b.agent as Agent;
   check(u.role==='ADMIN'&&a!=='dev'&&c.agents.some(x=>x.id===a)&&consent(d,a)&&badge(d,false)==='接続中'&&Number(b.version)===v);
   c.routes={...c.routes,[a]:{id,version:v+1}};
   ops.push(put(id,{...d,version:d.version+1},d.version,'devices'));
  }
  c.version++;ops.push(put('config',c,v||undefined));
 }
 ops.push(put(randomUUID(),{actor:u.owner,action:b.action,id,at:Date.now(),agent:b.agent},undefined,'audit'));
}
function matches(c:Config,d:Device,t:Task){
 const r=c.routes?.[t.agent];
 return (t.agent!==secretaryId||devOwner(d)&&t.role==='ADMIN')&&r?.id===d.id&&t.delivery?.id===d.id&&t.delivery.version===r.version&&consent(d,t.agent)&&(d.owner===t.actor||adminAccess(d,t)||d.shared);
}
export async function route(t:Task,c:Config,ops:Op[]){
 if(t.agent===secretaryId)check(t.role==='ADMIN'&&!t.parentId,'管理者から直接依頼してください。');
 const r=c.routes?.[t.agent],d=r&&await device(r.id);
 check(!c.paused);
 // A private owner listing connection must not take over other employees' drafts.
 if(t.agent==='listing'&&d&&d.owner!==t.actor&&!adminAccess(d,t)&&r?.id===c.routes?.dev?.id&&!t.parentId){
  ops.push(guardConfig(c))
  return
 }
 if(t.agent==='listing'&&d&&(d.owner===t.actor||adminAccess(d,t))&&r?.id===c.routes?.dev?.id)t.readOnly=true
 if(specialist(t.agent)){check(d&&(d.owner===t.actor||adminAccess(d,t))&&d.role==="ADMIN"&&consent(d,"analysis"));t.readOnly=true}
 check(r&&d&&consent(d,t.agent)&&(d.owner===t.actor||adminAccess(d,t)||d.shared),'担当の接続と依頼者範囲を確認してください。');
 ops.push(guardConfig(c));
 t.delivery={...r,name:person(d.owner)!.name,device:d.device};
 t.codex=true;
 t.progress=!automatic(d,t)?'本人の受信箱で確認待ち':t.delivery.name+'AIの処理待ち';
}
async function parentGuard(t:Task):Promise<Op[]>{
 if(!t.parentId)return [];
 const p=await task(t.parentId);check(p?.status==='waiting_dependency'&&p.actor===t.actor);
 return [{ConditionCheck:{TableName:table(),Key:key('task#'+p.id),ConditionExpression:'#d.#u=:u',ExpressionAttributeNames:{'#d':'data','#u':'updatedAt'},ExpressionAttributeValues:{':u':p.updatedAt}}}];
}
export async function manualResult(u:User,t:Task,result:string,ops:Op[]){
 const c=await config(),d=t.delivery&&await device(t.delivery.id);
 check(d&&!c.paused&&d.owner===u.owner&&allowed(u,t.agent)&&matches(c,d,t)&&!automatic(d,t)&&t.status==='queued'&&result&&result.length<=16000);
 await authorize(t);await authorize({...t,actor:d.owner,role:d.role});
 ops.push(...await parentGuard(t),guardConfig(c),...changes(step(t,'completed','本人の回答を保存',{result,...rules(c,t.agent)}),t));
}

async function candidates(c:Config,t:Task){
 if(!c.cooperation||c.cooperation==='off'||t.readOnly||t.path.length>(c.depth??3))return []
 const options=[]
 for(const a of c.agents){
  const r=c.routes?.[a.id]
  if(a.id===secretaryId||!r||specialist(a.id)&&!!t.parentId||t.path.includes(a.id)||!allowed({owner:t.actor,role:t.role},a.id))continue
  const dst=await device(r.id)
  if(!dst||!consent(dst,a.id)||(dst.owner!==t.actor&&!adminAccess(dst,t))||!automatic(dst,{...t,agent:a.id}))continue
  options.push({id:a.id,name:a.name,profile:a.profile??{skills:defaults[a.id]},state:badge(dst,c.paused)})
 }
 return options
}
export async function poll(raw:string,sig:string){
 check(enabled()&&raw.length<=48000);
 const b=JSON.parse(raw);
 check(typeof b.id==='string'&&/^[a-f0-9-]{36}$/.test(b.id)&&Number.isSafeInteger(b.seq)&&Math.abs(Date.now()-b.seq)<60000);
 const d=await device(b.id);
 check(d||typeof b.pub==='string'&&b.pub.length<=256);
 const k=createPublicKey(d?.pub??b.pub);
 check(k.asymmetricKeyType==='ed25519'&&verify(null,Buffer.from(raw),k,Buffer.from(sig,'base64')));
 const c=await config(),now=Date.now();
 if(!d){
  check(typeof b.code==='string'&&/^[a-f0-9-]{36}$/.test(b.code));
  const p=await get<Pair>(hash(b.code),'pairs');
  check(p&&p.version===1&&p.until>now&&person(p.owner)?.account===b.account&&typeof b.device==='string'&&/^[\p{L}\d _-]{1,24}$/u.test(b.device)&&typeof b.pub==='string');
  const n:Device={...p,version:1,id:b.id,device:b.device,pub:b.pub,account:b.account,last:0,seq:b.seq,state:'busy'};
  const ops=[put(hash(b.code),{version:2},1,'pairs'),put(n.id,n,undefined,'devices')];
  for(const a of n.agents){check(consent(n,a));await authorize({...n,actor:n.owner,agent:a} as unknown as Task)}
  if(n.agents.includes('dev')){
   const old=c.routes?.dev;
   check(!old||(await device(old.id))?.revoked,'先に旧端末を失効してください。');
   c.routes={...c.routes,dev:{id:n.id,version:c.version+1}};
   ops.push(put('config',{...c,version:c.version+1},c.version||undefined));
  }else ops.push(guardConfig(c));
  await tx(ops);return {paired:true,dev:n.agents.includes('dev')};
 }
 check(!d.revoked&&b.seq>d.seq&&d.role==='ADMIN');
 const n={...d,version:d.version+1,last:now,seq:b.seq,state:b.account===d.account?String(b.state).slice(0,16):'auth'};
 // Queue durable work even while this signed device reports offline/busy/auth.
 // Execution still passes the normal account, consent and lease gates below.
 if(devOwner(n))try{await dispatchSaleOffice(c,route)}catch{console.warn('OFFICE_SALE_RECHECK_REQUIRED')}
 const save=async(ops:Op[]=[])=>tx([guardConfig(c),put(n.id,n,d.version,'devices'),...ops]);
 if(c.paused||badge(n,false)!=='接続中'){await save();return {stop:true}}
 const parallel=b.parallel===true
 const runs=n.runs={...d.runs}
 const busy=Object.values(runs)
 if(!parallel&&busy.length)return {stop:true}
 const token=typeof b.attempt==='string'&&Object.hasOwn(runs,b.attempt)?b.attempt:undefined
 const expired=!b.attempt&&parallel?Object.keys(runs).find(k=>runs[k].expires<=now):undefined
 const slot=token??expired
 const current=slot?runs[slot].id:d.active
 const clear=()=>{if(slot)delete runs[slot];else delete n.active}
 if(current){
  const t=await task(current);
  if(slot&&t?.status==='running'&&t.lease!==slot){clear();await save();return {stop:true}}
  if(!t||t.status!=='running'||t.delivery?.id!==d.id){clear();await save();return {stop:true}}
  const valid=!expired&&automatic(d,t)&&matches(c,d,t)&&t.delivery.config===c.version&&(t.expires??0)>now;
  if(!valid){
   clear();
   await save(changes(step(t,'failed','実行履歴と差分の確認が必要です。自動再送停止'),t));return {stop:true};
  }
  if(t.lease!==b.attempt)return {stop:true};
  await authorize(t);await authorize({...t,actor:d.owner,role:d.role});
  if(t.parentId)check((await task(t.parentId))?.status==='waiting_dependency');
  if(b.readPart!==undefined){check(t.agent==='dev'&&t.document&&t.document.id===t.id&&Number.isInteger(b.readPart)&&b.readPart>=0&&b.readPart<t.document.count);const piece=await readPiece(t.id,b.readPart);check(piece&&piece.digest===t.document.hash);return {part:piece.part}}
  if(b.result!==undefined){
   check(typeof b.result==='string'&&b.result.trim()&&b.result.length<=32000);
   clear();
   if(!b.failed&&b.decision&&c.cooperation&&c.cooperation!=='off'){
    const ops=await parentGuard(t)
    const plan=decision(b.decision,(await candidates(c,t)).map(a=>a.id))
    if(c.cooperation==='active'&&plan.target){
     const {child,ops:extra}=assignChild(c,t,plan,b.result)
     await authorize(child)
     // save already guards the same config; avoid duplicate transaction keys.
     const checks:Op[]=[]
     await route(child,c,checks)
     await save([...ops,...extra,...changes(child)]);return {accepted:true}
    }
    const human=c.cooperation==='active'&&plan.action==='human'
    await save([...ops,...changes(step(t,human?'waiting_input':'completed',human?plan.reason:'判断を記録・回答を保存',{decision:t.childId?t.decision:plan,finalDecision:plan,result:b.result}),t)]);return {accepted:true}
   }
   await save([...await parentGuard(t),...changes(step(t,b.failed?'failed':'completed',b.failed?'実行停止・差分要確認':'処理結果を保存',{result:b.result}),t)]);return {accepted:true};
  }
  if(slot)runs[slot]={...runs[slot],expires:now+90000}
  await save([...await parentGuard(t),...changes({...t,expires:now+90000,updatedAt:new Date(Math.max(now,Date.parse(t.updatedAt)+1)).toISOString()},t)]);return {continue:true};
 }
 if(b.attempt!==undefined||b.result!==undefined||b.readPart!==undefined){await save();return {stop:true}}
 for(const a of n.agents)await authorize({agent:a,actor:n.owner,role:n.role} as Task);
 for(const row of await list<Task>('device#'+d.id,100)){
  const t=await task(row.id);
  if(!t||busy.some(run=>run.agent===t.agent)||!matches(c,d,t)||!automatic(d,t)||t.status!=='queued'||t.tries>=4)continue;
  if(t.deadline&&t.deadline<=now){
   await save(changes(step(t,'cancelled','回答期限を超過しました'),t));return {wait:true}
  }
  if(t.document&&b.documents!==true)continue;
  const usageKey=d.id+day()
  if(t.parentId&&(await task(t.parentId))?.status!=='waiting_dependency')continue;
  await authorize(t);await authorize({...t,actor:d.owner,role:d.role});
  const a=c.agents.find(x=>x.id===t.agent)!;
  // Only fresh direct admin instructions on the pinned device. Never promote a verification or a handoff.
  const desktopTask=b.desktopV2===true&&adminAccess(d,t)&&!t.parentId&&!t.reply&&t.kind==='admin_desktop'&&!t.sourceEvent&&!t.document&&!t.mailState&&t.agent!=='dev'&&t.tries===0;
  if(t.kind==='admin_desktop'&&!desktopTask){
   if(b.desktopV2!==true)continue;
   await save(changes(step(t,'failed','指定PCの実行条件を確認できません。再操作前に結果を照合してください。'),t));return {wait:true}
  }
  let facts='';
  if(desktopTask){facts=t.inventoryId?'対象在庫ID '+t.inventoryId:'在庫未指定。対象を一意に特定できなければ変更禁止。'}
  else if(t.agent==='listing'&&t.readOnly&&!t.inventoryId){
   facts='在庫未指定。依頼文の情報だけで原稿・改善案・価格案を作成。不足する事実は明記。公開・価格変更禁止。'
  }else if(t.agent!=='dev'&&!specialist(t.agent)){
   try{facts=(await business({...t,agent:t.agent})).facts}
   catch{await save(changes(step(t,'waiting_input','対象の在庫番号や参照条件を確認してください。'),t));return {wait:true}}
  }
  const attempt=randomUUID();
  if(parallel)runs[attempt]={id:t.id,agent:t.agent,expires:now+90000}
  else n.active=t.id;
  const next=step(t,'running',d.device+' で実行中',{...rules(c,t.agent),delivery:{...t.delivery!,attempt,config:c.version},tries:t.tries+1,lease:attempt,expires:Date.now()+90000});
  let guards:Op[]
  if(t.kind==='transfer'&&t.parentId&&!t.acceptedAt){
   const parent=await task(t.parentId)
   check(parent?.childId===t.id&&parent.actor===t.actor&&parent.status==='waiting_dependency')
   next.acceptedAt=next.updatedAt
   next.responsible=t.agent
   guards=changes(step(parent,'waiting_dependency',a.name+'が担当移管を受諾・対応中',{responsible:t.agent}),parent)
  }else guards=await parentGuard(t)
  await save([...guards,...changes(next,t),countCall(t.root),{Update:{TableName:table(),Key:key(usageKey,'deviceUsage'),UpdateExpression:'ADD #data :one',ExpressionAttributeNames:{'#data':'data'},ExpressionAttributeValues:{':one':1}}}]);
  return {job:{desktopTask,scope:desktopTask?a.profile:undefined,options:await candidates(c,t),cooperation:c.cooperation,reply:t.reply,readOnly:specialist(t.agent)||t.readOnly,document:t.document,adminDesktop:t.agent==='dev'&&!t.parentId&&!t.reply&&!t.readOnly&&!t.sourceEvent&&!t.kind&&adminAccess(d,t),directOwner:t.agent==='dev'&&!t.readOnly&&!t.parentId&&!t.reply&&t.actor===d.owner&&devOwner(d)&&t.role==='ADMIN',id:t.id,agent:specialist(t.agent)?'analysis':t.agent,roleName:a.name,attempt,text:t.text,manual:next.manualSnapshot,knowledge:a.knowledge,facts}};
 }
 await save();return {wait:true};
}
