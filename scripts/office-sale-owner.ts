import {approvedTrade,type Assessment} from '../lib/saleCandidates/tradeAssessment';
// Designated PC: the signed sale route is authoritative. Never accept an order body, URL, price or patch from a model.
import {createHash,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {DynamoDBClient} from '@aws-sdk/client-dynamodb';
import {DynamoDBDocumentClient,GetCommand,TransactWriteCommand} from '@aws-sdk/lib-dynamodb';
import {LambdaClient,InvokeCommand} from '@aws-sdk/client-lambda';
import {ownerToken,validReadback} from '../lib/office/saleOwner';
import type {SaleOfficeRecord} from '../lib/saleCandidates/officeWorkflow';
const path='E:/Belloシステム開発/Workspaces/worktrees/parallel-office/scripts/office-sale-role.cjs';
const agent='specialist-3cb362a16ac96f76';
const region='us-west-2',profile='Bello';
const sales='amplify-d4hkkg7dty2du-claudeinventorymanagementsystem5vb-PurchaseNotificationsDF9E0035-1LOPVUVUESZHX-CandidatesD2043412-1G2QDUIMMLZMX';
const office='amplify-d4hkkg7dty2du-claudeinventorymanagementsystem5vbvc7-bra-InquiryRuntime66216E40-I6GGYXM8PPIO-InboxA8E05DC3-10EK9UF80OI1T';
const db=DynamoDBDocumentClient.from(new DynamoDBClient({region,profile}));
const get=async(TableName:string,Key:Record<string,string>)=>(await db.send(new GetCommand({TableName,Key,ConsistentRead:true}))).Item;
const key=(sk:string)=>({pk:'OFFICE#BELLO#room',sk});
const valid=(s:string)=>/^[a-f0-9]{64}$/.test(s);
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
function role(){
 if(digest(readFileSync(path,'utf8'))!=='c3828f2f47afD2365eaec231aaa14f9aedf77b4c906101e587c0eba5a068d082'.toLowerCase())throw Error('ROLE_PIN');
 return require('./office-sale-role.cjs');
}
async function inspect(taskId:string){
 if(!valid(taskId))throw Error('TASK_ID');
 const gate=await role().inspect(taskId);
 if(!valid(gate.id)||!['SCREEN_CHECK','VERIFY'].includes(gate.action))throw Error('NOT_ASSIGNED');
 const id=gate.id;
 const [record,c,a,t,last,flow,plan,config]=await Promise.all([get(sales,{id:'OFFICE_SALE:'+id}),get(sales,{id}),get(sales,{id:'AUTO:'+id}),get(office,key('task#'+taskId)),get(sales,{id:'OFFICE_OWNER:'+id}),get(office,{pk:'OFFICE#BELLO#saleWorkflows',sk:id}),get('BelloEconveniWorkflow',{pk:'SALE_EC#'+id}),get(office,key('config'))]);
 const row=record as SaleOfficeRecord,task=t?.data;
 if(!row?.facts.ownerRequired||!a?.officeOwner||a.version!==gate.version||!c||!task||task.agent!==agent||task.status!=='completed'||flow?.data?.status!=='OPEN'||(flow.data.saleRetry??digest('sale-office-v1:'+id+':sale'))!==taskId||config?.data?.version!==task.delivery?.config||!row.guards?.some(g=>g.table==='candidate'&&g.id===a.id&&g.version===a.version)||!row.guards.some(g=>g.id===id&&g.version===c.updatedAt))throw Error('WAIT_FOR_CURRENT_ASSIGNMENT');
 const token=ownerToken(row);
 const decision=last?.token===token&&last.taskId===taskId&&last.config===task.delivery.config&&last.device===task.delivery.id?last.action:null;
 const view={trade:a.trade,previousAssessment:last?.assessment,taskId,id,token,decision,channel:c.channel,orderId:c.orderId,listing:c.externalListingId,job:a.state,reason:a.reason,screen:gate.action,receipt:gate.receipt,productId:plan?.productId,ownerAdvice:String(task.result??'').slice(0,1000),facts:row.facts};
 return {view,gate,row,c,a,task,last};
}
async function main(){
 const [mode,taskId,token,action,proof,...extra]=process.argv.slice(2);
 if(mode==='list'){
  for(const entry of await role().queue(true)){
   if(!entry.id||!valid(entry.taskId))continue;
   try{console.log(JSON.stringify((await inspect(entry.taskId)).view));}catch(e){console.log(entry.taskId,(e as Error).message.slice(0,70));}
  }
  return;
 }
 const {view,gate,row,c,a,task,last}=await inspect(taskId);
 if(mode==='inspect')return console.log(JSON.stringify(view));
 if(mode!=='act'||extra.length||token!==view.token||!['ASSESS','DISPATCH','RECHECK','SCREEN','HOLD','WAIT','CONFIRM'].includes(action))throw Error('STALE_OR_INVALID');
 const id=view.id,now=Date.now(),at=new Date(now).toISOString();
 if(Date.parse(c.receivedAt)<now-86400000&&action!=='CONFIRM'&&action!=='ASSESS')throw Error('FINAL_CHECK_ONLY');
 let assessment:Assessment|undefined;
 if(action==='ASSESS'){
  if(c.state!=='PENDING'||a.state!=='SALE_AUTO_ACTIVE'||a.reason!=='TRADE_ASSESSMENT'||!a.trade||a.trade.version!==c.updatedAt||a.trade.key!==row.facts.trade?.key)throw Error('STALE_TRADE');
  const raw=readFileSync(0,'utf8').replace(/^\uFEFF/,'').trim();
  if(!raw||raw.length>3500)throw Error('INVALID_ASSESSMENT');
  assessment=JSON.parse(raw) as Assessment;
  if(!approvedTrade(a.trade,assessment))throw Error('EVIDENCE_INCOMPLETE');
 }
 if(action==='CONFIRM'){
  if(!proof||proof.length>1024||gate.action!=='VERIFY'||a.state!=='SALE_AUTO_COMPLETE'||!validReadback(row,proof))throw Error('READBACK_MISMATCH');
 }else if(proof)throw Error('UNEXPECTED_INPUT');
 if(action==='DISPATCH'&&(a.state!=='SALE_AUTO_ACTIVE'||a.nextAt>now||row.facts.waitingPayment||gate.action!=='VERIFY'))throw Error('NOT_DISPATCHABLE');
 if(view.decision==='CONFIRM'||view.decision===action&&action!=='ASSESS'&&(!['DISPATCH','RECHECK'].includes(action)||!(Date.parse(last?.at)<now-60000)))return console.log('ALREADY_RECORDED');
 const decision={...(assessment?{assessment}:{}),taskId,candidateId:id,device:task.delivery.id,config:task.delivery.config,token,action,at,jobVersion:a.version,revision:randomUUID(),proof:proof??''};
 const ownerId='OFFICE_OWNER:'+id;
 const guard=(TableName:string,Key:Record<string,string>,ConditionExpression:string,ExpressionAttributeValues:Record<string,unknown>,ExpressionAttributeNames:Record<string,string>)=>({ConditionCheck:{TableName,Key,ConditionExpression,ExpressionAttributeValues,ExpressionAttributeNames}});
 await db.send(new TransactWriteCommand({TransactItems:[
  guard(office,key('config'),'#d.#v=:v AND #d.paused=:off',{':v':decision.config,':off':false},{'#d':'data','#v':'version'}),
  guard(office,key('task#'+taskId),'#d.updatedAt=:at AND #d.#s=:done',{':at':task.updatedAt,':done':'completed'},{'#d':'data','#s':'status'}),
  guard(office,{pk:'OFFICE#BELLO#devices',sk:decision.device},'#d.#state=:ready AND #d.#last>:min AND (attribute_not_exists(#d.revoked) OR #d.revoked=:no)',{':ready':'ready',':min':now-90000,':no':false},{'#d':'data','#state':'state','#last':'last'}),
  guard(sales,{id:'AUTOMATION_CONFIG'},'#e=:y',{':y':true},{'#e':'enabled'}),
  guard(sales,{id:row.id},'#v=:v AND #s=:open',{':v':row.version,':open':'OFFICE_SALE_ACTIVE'},{'#v':'version','#s':'state'}),
  guard(sales,{id:a.id},'#v=:v',{':v':a.version},{'#v':'version'}),
  guard(sales,{id},'#u=:v',{':v':c.updatedAt},{'#u':'updatedAt'}),
  {Put:{TableName:sales,Item:{id:ownerId,...decision},...(last?{ConditionExpression:'#rev=:v',ExpressionAttributeNames:{'#rev':'revision'},ExpressionAttributeValues:{':v':last.revision}}:{ConditionExpression:'attribute_not_exists(id)'})}},
  {Put:{TableName:sales,Item:{id:ownerId+':'+decision.revision,...decision},ConditionExpression:'attribute_not_exists(id)'}}
 ]}));
 console.log('DECISION_RECORDED',action,id);
 if(action==='ASSESS'||action==='DISPATCH'||action==='RECHECK'){
  const res=await new LambdaClient({region,profile,maxAttempts:1}).send(new InvokeCommand({FunctionName:'amplify-d4hkkg7dty2du-claud-SaleAutomation5211310A-hnWj6w7S4gty',InvocationType:'Event',Payload:Buffer.from(JSON.stringify({mode:'OFFICE_OWNER_STEP',ids:[id]}))}));
  console.log(res.StatusCode===202?'ACCEPTED_NOT_VERIFIED':'RECHECK_REQUIRED');
 }
}
main().catch(e=>{console.error(e.name,e.name==='Error'?e.message.slice(0,80):'RECHECK_REQUIRED');process.exitCode=1;});
