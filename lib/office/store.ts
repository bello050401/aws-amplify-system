import {DynamoDBClient} from '@aws-sdk/client-dynamodb';
import {DynamoDBDocumentClient,GetCommand,PutCommand,QueryCommand,TransactWriteCommand,type TransactWriteCommandInput} from '@aws-sdk/lib-dynamodb';
import {SQSClient,SendMessageCommand} from '@aws-sdk/client-sqs';
import {runtimeConfig} from '@/lib/inquiry/runtime/config';
import {initial,type Task,type Config,type User,visible,day} from './model';
const db=DynamoDBDocumentClient.from(new DynamoDBClient({region:'us-west-2'}),{marshallOptions:{removeUndefinedValues:true}});
const queue=new SQSClient({region:'us-west-2'});
export type Op=NonNullable<TransactWriteCommandInput['TransactItems']>[number];
export const key=(sk:string,partition='room')=>({pk:'OFFICE#BELLO#'+partition,sk});
export const table=()=>runtimeConfig().table;
export async function get<T>(sk:string,p='room'):Promise<T|undefined>{
 const r=await db.send(new GetCommand({TableName:table(),Key:key(sk,p),ConsistentRead:true}));
 return r.Item?.data as T|undefined;
}
export const config=async()=>await get<Config>('config')??structuredClone(initial);
export const task=(id:string)=>get<Task>('task#'+id);
export function put(sk:string,data:unknown,prev?:string|number,p='room'):Op{
 return {Put:{TableName:table(),Item:{...key(sk,p),data},ConditionExpression:prev===undefined?'attribute_not_exists(pk)':'#data.#v=:prev',...(prev!==undefined?{ExpressionAttributeNames:{'#data':'data','#v':typeof prev==='number'?'version':'updatedAt'},ExpressionAttributeValues:{':prev':prev}}:{})}};
}
export async function tx(ops:Op[]){
 const input={TransactItems:ops,ClientRequestToken:crypto.randomUUID()};
 // Simultaneous submissions share a rate counter. Never retry failed conditions.
 for(let attempt=0;;attempt++){
  try{return await db.send(new TransactWriteCommand(input))}
  catch(err){
   const reasons=(err as {CancellationReasons?:{Code?:string}[]})?.CancellationReasons;
   if(attempt>=5||!(err instanceof Error)||err.name!=='TransactionCanceledException'||
      !reasons?.some(r=>r.Code==='TransactionConflict')||
      reasons.some(r=>r.Code!=='None'&&r.Code!=='TransactionConflict'))throw err;
   await new Promise(resolve=>setTimeout(resolve,(25+Math.random()*50)*2**attempt));
  }
 }
}
export function changes(t:Task,prev?:Task):Op[]{
 const ops=[put('task#'+t.id,t,prev?.updatedAt)];
 const index={privateOwner:t.privateOwner,codex:t.codex,id:t.id,agent:t.agent,role:t.role,parentId:t.parentId,actor:t.actor,status:t.status,at:t.at,due:t.status==='running'?t.expires:t.due};
 const entry=(p:string,sk:string):Op=>({Put:{TableName:table(),Item:{...key(sk,p),data:index}}});
 ops.push(entry('recent',t.at+'#'+t.id));
 if(t.text.startsWith('【広告分析レポート】')&&t.agent.startsWith('specialist-')&&t.privateOwner===t.actor&&!t.parentId){
  const scope=adPartition(t.actor,t.agent)
  if(!prev)ops.push(entry(scope,t.at+'#'+t.id))
  if(t.status==='completed'&&prev?.status!=='completed'&&t.result?.trim())ops.push(entry(scope+'#done',t.updatedAt+'#'+t.id))
 }
 if(t.delivery){
   if(t.status==='running')ops.push(entry('deviceLeases',t.id));
   else if(prev?.status==='running')ops.push({Delete:{TableName:table(),Key:key(t.id,'deviceLeases')}});
 }
 if(!prev||prev.status!==t.status){
  const kind=!prev?(t.parentId?'assignment':'employee'):t.status==='completed'?'result':t.status==='failed'?'failure':t.status
  const eventId=t.id+'#'+t.updatedAt
  ops.push(put(eventId,{eventId,kind,source:'office',target:t.inventoryId??t.agent,at:t.updatedAt,change:t.progress,objective:t.root,actor:t.actor,role:t.role,related:t.parentId,task:t.id},undefined,'officeEvents'))
 }
 if(t.delivery&&t.status==='waiting_dependency'&&prev?.status!=='waiting_dependency')
  ops.push({Delete:{TableName:table(),Key:key(t.id,'device#'+t.delivery.id)}})
 if(prev?.delivery&&prev.status==='waiting_dependency'&&t.delivery&&t.status!=='waiting_dependency')
  ops.push({Delete:{TableName:table(),Key:key(t.id,'pending')}})
 if(t.delivery&&t.status!=='waiting_dependency'){
  const p='device#'+t.delivery.id;
  if(['queued','running'].includes(t.status))ops.push(entry(p,t.id));
  else ops.push({Delete:{TableName:table(),Key:key(t.id,p)}});
  if(prev?.delivery&&prev.delivery.id!==t.delivery.id)ops.push({Delete:{TableName:table(),Key:key(t.id,'device#'+prev.delivery.id)}});
 }else if(['queued','running','waiting_dependency'].includes(t.status))ops.push(entry('pending',t.id));
 else ops.push({Delete:{TableName:table(),Key:key(t.id,'pending')}});
 return ops;
}
export async function list<T>(partition:string,limit:number){
 const r=await db.send(new QueryCommand({TableName:table(),KeyConditionExpression:'pk=:pk',ExpressionAttributeValues:{':pk':key('',partition).pk},Limit:limit,ScanIndexForward:false,ConsistentRead:true}));
 return (r.Items??[]).map(x=>x.data as T);
}
// Rotate the recovery window even if a full page is awaiting dependencies.
export async function recoveryPage(){
 const cursor=await get<string>('recoveryCursor');
 const page=await db.send(new QueryCommand({TableName:table(),KeyConditionExpression:'pk=:pk',ExpressionAttributeValues:{':pk':key('','pending').pk},Limit:100,ConsistentRead:true,ExclusiveStartKey:cursor?key(cursor,'pending'):undefined}));
 if(cursor||page.LastEvaluatedKey)await db.send(new PutCommand({TableName:table(),Item:{...key('recoveryCursor'),data:page.LastEvaluatedKey?.sk??''}}));
 return (page.Items??[]).map(row=>row.data as Pick<Task,'id'|'due'>);
}
export const adPartition=(owner:string,agent:string)=>'adReports#'+owner+'#'+agent
export async function snapshot(u:User){
 const [cfg,messages,entries,active,usage,health]=await Promise.all([config(),list('chat',60),list<Task>('recent',40),list<Task>('pending',100),get<number>(day(),'usage'),get<{at:number;mail:boolean}>('localHealth')]);
 const ads=cfg.agents.find(a=>a.name==='広告管理担当'&&a.id.startsWith('specialist-'))
 const scope=ads&&adPartition(u.owner,ads.id)
 const reports=scope&&u.role==='ADMIN'?(await Promise.all([list<Task>(scope,1),list<Task>(scope+'#done',1)])).flat().filter(r=>r.agent===ads?.id&&r.actor===u.owner):[]
 const filtered=[...new Map([...entries,...active,...reports].filter(t=>visible(u,t)).map(x=>[x.id,x])).values()];
 const tasks=(await Promise.all(filtered.map(t=>task(t.id)))).filter((t):t is Task=>!!t&&visible(u,t)).map(t=>{const rest={...t};delete rest.lease;delete rest.expires;delete rest.modelPending;return rest});
 const localOnline=!!health&&Date.now()-health.at<180000;
 return {...cfg,...u,localOnline,mailReady:localOnline&&!!health?.mail,messages:messages.reverse(),tasks,usedToday:u.role==='ADMIN'?usage??0:undefined,agents:cfg.agents.map(a=>u.role==='ADMIN'?a:{...a,knowledge:'',manager:''})};
}
export async function notify(id:string){
 try{await queue.send(new SendMessageCommand({QueueUrl:runtimeConfig().queueUrl,MessageBody:JSON.stringify({action:'OFFICE',id})}))}catch{console.warn('OFFICE_OUTBOX_PENDING')}
}
// Usage is tracked atomically with the lease. It is not a per-request quota.
export function countCall(root:string):Op{
 return {Update:{TableName:table(),Key:key(root,'calls'),UpdateExpression:'ADD #data :one',ExpressionAttributeNames:{'#data':'data'},ExpressionAttributeValues:{':one':1}}};
}
export function limit(sk:string,max:number,p='limits'):Op{
 return {Update:{TableName:table(),Key:key(sk,p),UpdateExpression:'ADD #data :one',ConditionExpression:'attribute_not_exists(#data) OR #data < :cap',ExpressionAttributeNames:{'#data':'data'},ExpressionAttributeValues:{':one':1,':cap':max}}};
}
export function guardConfig(cfg:Config):Op{
 return {ConditionCheck:{TableName:table(),Key:key('config'),ConditionExpression:cfg.version?'#data.#v=:v':'attribute_not_exists(pk)',...(cfg.version?{ExpressionAttributeNames:{'#data':'data','#v':'version'},ExpressionAttributeValues:{':v':cfg.version}}:{})}};
}
