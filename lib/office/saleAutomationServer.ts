import {ownerConfirmed,type OwnerDecision} from './saleOwner';
import {GetCommand,QueryCommand,PutCommand,TransactWriteCommand} from '@aws-sdk/lib-dynamodb';
import {randomUUID} from 'node:crypto';
import {inventoryDdb as db,inventoryTable} from '../inventory/categoryPersistence';
import {candidateConfig} from '../saleCandidates/store';
import {SALE_OFFICE_ACTIVE,type SaleOfficeRecord} from '../saleCandidates/officeWorkflow';
import {advanceSaleOffice,SALE_AGENT,INVENTORY_AGENT,type SaleOfficeState} from './saleAutomation';
import {get,put,tx,changes,task,guardConfig,table as officeTable,key,type Op} from './store';
import type {Task,Config} from './model';
import {authorize} from './worker';
import {ECONVENI_WORKFLOW_TABLE} from '../listing/econveni/runtimeStore';

/** Runs only within authenticated, signed subscription-device polling. No paid AI path. */
export async function dispatchSaleOffice(c:Config,route:(t:Task,c:Config,ops:Op[])=>Promise<void>){
 if(process.env.OFFICE_SALE_AUTOMATION==='0'||c.paused||!process.env.OFFICE_DEV_OWNER)return;
 if(![SALE_AGENT,INVENTORY_AGENT,'dev'].every(id=>c.agents.some(a=>a.id===id)))return;
 const table=process.env.SALE_CANDIDATES_TABLE||candidateConfig().tableName;
 const cursor=await get<Record<string,unknown>>('saleOfficeCursor');
 const page=await db.send(new QueryCommand({TableName:table,IndexName:'ByState',KeyConditionExpression:'#s=:s',ExpressionAttributeNames:{'#s':'state'},ExpressionAttributeValues:{':s':SALE_OFFICE_ACTIVE},Limit:5,ExclusiveStartKey:cursor}));
 for(const indexed of page.Items??[]){
  try{
  const row=(await db.send(new GetCommand({TableName:table,Key:{id:indexed.id},ConsistentRead:true}))).Item as SaleOfficeRecord|undefined;
  if(!row||row.state!==SALE_OFFICE_ACTIVE)continue;
  await advanceSaleOffice(row,c,{owner:process.env.OFFICE_DEV_OWNER,read:task,state:()=>get<SaleOfficeState>(row.candidateId,'saleWorkflows'),
   confirmedAt:async taskId=>{
    const decision=(await db.send(new GetCommand({TableName:table,Key:{id:'OFFICE_OWNER:'+row.candidateId},ConsistentRead:true}))).Item as OwnerDecision|undefined;
    return decision&&ownerConfirmed(row,taskId,decision,c.routes?.[SALE_AGENT]?.id,c.version)?decision.at:undefined;
   },
   save:async(next,previous,tasks)=>{
    const ops:Op[]=[];
    for(const t of tasks){await authorize(t);await route(t,c,[]);ops.push(...changes(t));}
    await tx([...ops,guardConfig(c),put(row.candidateId,next,previous?.updatedAt,'saleWorkflows')]);
   },
   close:async proof=>{
    if(!row.guards?.length)return false;
    await authorize(proof[0]);
    const ownerChecks:Op[]=[];
    if(row.facts.ownerRequired){
     const id='OFFICE_OWNER:'+row.candidateId;
     const decision=(await db.send(new GetCommand({TableName:table,Key:{id},ConsistentRead:true}))).Item as OwnerDecision|undefined;
     if(!decision||!ownerConfirmed(row,proof[0].id,decision,c.routes?.[SALE_AGENT]?.id,c.version))return false;
     ownerChecks.push({ConditionCheck:{TableName:table,Key:{id},ConditionExpression:'#at=:at AND #token=:t AND #a=:confirm',ExpressionAttributeNames:{'#at':'at','#token':'token','#a':'action'},ExpressionAttributeValues:{':at':decision.at,':t':decision.token,':confirm':'CONFIRM'}}});
    }
    try{await db.send(new TransactWriteCommand({TransactItems:[
     guardConfig(c),
     ...ownerChecks,
     ...proof.map(t=>({ConditionCheck:{TableName:officeTable(),Key:key('task#'+t.id),ConditionExpression:'#d.#v=:v AND #d.#s=:done',ExpressionAttributeNames:{'#d':'data','#v':'updatedAt','#s':'status'},ExpressionAttributeValues:{':v':t.updatedAt,':done':'completed'}}})),
     ...row.guards.map(g=>({ConditionCheck:{TableName:g.table==='candidate'?table:g.table==='ec'?ECONVENI_WORKFLOW_TABLE:inventoryTable(g.table==='zaico'?'ZaicoTransitionRecord':'Inventory'),Key:g.table==='ec'?{pk:g.id}:{id:g.id},ConditionExpression:'#v=:v',ExpressionAttributeNames:{'#v':g.field},ExpressionAttributeValues:{':v':g.version}}})),
     {Update:{TableName:table,Key:{id:row.id},UpdateExpression:'SET #s=:done,#v=:next,updatedAt=:at',ConditionExpression:'#v=:v AND #s=:active',ExpressionAttributeNames:{'#s':'state','#v':'version'},ExpressionAttributeValues:{':done':'OFFICE_SALE_COMPLETE',':next':randomUUID(),':at':new Date().toISOString(),':v':row.version,':active':SALE_OFFICE_ACTIVE}}},
    ]}));return true;}catch(e){if(!['ConditionalCheckFailedException','TransactionCanceledException'].includes((e as Error).name))throw e;return false;}
   },
  });
  }catch{console.warn('OFFICE_SALE_DISPATCH_RECHECK_REQUIRED')}
 }
 // Cursor is advisory; transactional task identities prevent duplicate submissions.
 await db.send(new PutCommand({TableName:officeTable(),Item:{...key('saleOfficeCursor'),data:page.LastEvaluatedKey??undefined}}));
}
