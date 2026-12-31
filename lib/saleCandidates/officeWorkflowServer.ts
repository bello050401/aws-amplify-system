import {inventoryCategoryIds} from '../inventory/categories';
import {equal} from '../zaico/transition/protocol';
import {GetCommand,PutCommand,QueryCommand,type DynamoDBDocumentClient,type QueryCommandInput} from '@aws-sdk/lib-dynamodb';
import {randomUUID} from 'node:crypto';
import {SALE_OFFICE_ACTIVE,saleOfficeKey,fingerprint,verifySaleOffice,type SaleOfficeRecord} from './officeWorkflow';
import type {SaleCandidate} from './model';
import type {AutomationJob} from './automationCore';
import type {PostSalePlan} from './postSaleModel';
import {decodeTransitionRecord} from '../zaico/transition/recordEncoding';
import {verifySaleZaicoConsistency} from '../zaico/transition/saleSplitGuard';

export function createSaleOfficeOutbox(db:DynamoDBDocumentClient,table:string,inventoryTable:string,workflowTable:string,zaicoTable?:string){
 const read=async<T>(table:string,key:Record<string,string>)=>(await db.send(new GetCommand({TableName:table,Key:key,ConsistentRead:true}))).Item as T|undefined;
 const get=(id:string)=>read<SaleOfficeRecord>(table,{id:saleOfficeKey(id)});
 async function refresh(candidateId:string,seed=false,reopen=false){
  if(!/^[a-f0-9]{64}$/.test(candidateId))return;
  const old=await get(candidateId);
  if(!old&&!seed||old&&old.state!==SALE_OFFICE_ACTIVE&&!reopen)return;
  const c=await read<SaleCandidate>(table,{id:candidateId});if(!c||c.id!==candidateId)return;
  const [job,source,sold,plan]=await Promise.all([
   read<AutomationJob>(table,{id:'AUTO:'+candidateId}),
   c.result?read<Record<string,unknown>>(inventoryTable,{id:c.result.sourceId}):undefined,
   c.result?read<Record<string,unknown>>(inventoryTable,{id:c.result.soldId}):undefined,
   c.result?read<PostSalePlan>(workflowTable,{pk:'SALE_EC#'+candidateId}):undefined,
  ]);
  const facts=verifySaleOffice(c,job,source,sold,plan);
  const guards:NonNullable<SaleOfficeRecord['guards']>=[{table:'candidate',id:c.id,field:'updatedAt',version:c.updatedAt},...[...new Map([source,sold].filter((r):r is Record<string,unknown>=>!!r).map(r=>[String(r.id),r])).values()].map(r=>({table:'inventory' as const,id:String(r.id),field:'updatedAt' as const,version:String(r.updatedAt)})),...(plan?[{table:'ec' as const,id:'SALE_EC#'+c.id,field:'updatedAt' as const,version:plan.updatedAt}]:[])];
  if(job)guards.push({table:'candidate',id:'AUTO:'+c.id,field:'version',version:job.version});
  if(facts.saleComplete&&!facts.waitingPayment){
   if(!zaicoTable){facts.zaicoState='PENDING';facts.pending.push('ZAICO_CONFIGURATION_MISSING');}
   else{
    const peers:Record<string,unknown>[]=[];
    const members=plan?.stockSnapshot?.members;
    if(plan?.state==='COMPLETE'&&facts.ownerRequired&&facts.available!==facts.remainingQuantity&&(!members||members.length<2))facts.issues.push('SHARED_STOCK_MISSING');
    if(members&&members.length>1&&plan?.state==='COMPLETE'&&facts.ownerRequired){
     const extra=members.filter(m=>m.id!==facts.sourceId);
     if(extra.length>40||new Set(members.map(m=>m.id)).size!==members.length||
        members.some(m=>!Number.isSafeInteger(m.quantity)||m.quantity<0)||
        members.find(m=>m.id===facts.sourceId)?.quantity!==facts.remainingQuantity||
        extra.some(m=>m.id===facts.soldId)||members.reduce((sum,m)=>sum+m.quantity,0)!==facts.available){
      facts.issues.push('SHARED_STOCK_INVALID');
     }else{
      facts.sharedStock=[];
      for(const m of extra){
       const item=await read<Record<string,unknown>>(inventoryTable,{id:m.id});
       if(!item||item.id!==m.id||item.updatedAt!==m.version||item.quantity!==m.quantity||item.deletedAt||item.isDeleted||item.saleEndDate){
        facts.issues.push('SHARED_STOCK_CHANGED');continue;
       }
       guards.push({table:'inventory',id:m.id,field:'updatedAt',version:m.version});
       peers.push(item);facts.sharedStock.push({inventoryId:m.id,quantity:m.quantity,sku:String(item.sku??'')});
      }
     }
    }
    const states=await Promise.all([...new Set([c.result!.sourceId,c.result!.soldId,...peers.map(p=>String(p.id))])].map(async id=>{const row=await read<Record<string,unknown>>(zaicoTable,{id:'transition#item#'+id});return row?decodeTransitionRecord(row):undefined;}));
    const check=verifySaleZaicoConsistency({source,sold,states:states.filter((s):s is NonNullable<typeof s>=>!!s)});
    for(const state of states)if(state)guards.push({table:'zaico',id:state.id,field:'version',version:String(state.version)});
    facts.zaicoState=check.status;
    facts.zaicoComparison=[];
    for(const item of [source,sold,...peers]){
     if(!item||facts.zaicoComparison.some(x=>x.inventoryId===item.id))continue;
     const state=states.find(x=>x?.inventoryId===item.id);
     if(!state||state.status!=='OK'||state.sourceId!==String(item.sourceInventoryId)||!state.remoteBase)continue;
     const remote=state.remoteBase as Record<string,unknown>;
     const nameMatches=typeof item.name==='string'&&!!item.name.trim()&&item.name===remote.name;
     facts.zaicoComparison.push({inventoryId:String(item.id),localQuantity:typeof item.quantity==='number'?item.quantity:null,zaicoQuantity:typeof remote.quantity==='number'?remote.quantity:null,nameMatches,categoryMatches:equal(inventoryCategoryIds(item),remote.categoryIds),quantityMatches:equal(item.quantity??null,remote.quantity??null)});
     if(!nameMatches&&!facts.issues.includes('ZAICO_NAME_UNCONFIRMED'))facts.issues.push('ZAICO_NAME_UNCONFIRMED');
    }
    for(const peer of peers){
     const match=facts.zaicoComparison.find(r=>r.inventoryId===peer.id);
     const peerState=states.find(s=>s?.inventoryId===peer.id);
     const duplicate=[source,sold,...peers].some(other=>other&&other.id!==peer.id&&String(other.sourceInventoryId)===String(peer.sourceInventoryId));
     if(duplicate||!peer.sourceInventoryId||(Array.isArray(peerState?.saleSplitHolds)&&peerState.saleSplitHolds.length>0)||!match||!match.categoryMatches||!match.quantityMatches||!match.nameMatches){
      facts.zaicoState='REVIEW';facts.issues.push('SHARED_STOCK_ZAICO_UNCONFIRMED');
     }
    }
    if(check.status==='REVIEW')facts.issues.push('ZAICO_SALE_REVIEW_REQUIRED');
    if(check.status==='PENDING')facts.pending.push('ZAICO_SYNC_PENDING');
   }
  }
  const now=new Date().toISOString();
  const pendingSince=facts.pending.length?(old?.pendingSince&&fingerprint(old.facts.pending)===fingerprint(facts.pending)&&old.facts.saleComplete===facts.saleComplete?old.pendingSince:now):undefined;
  if(pendingSince&&facts.saleComplete&&!facts.waitingPayment&&Date.now()-Date.parse(pendingSince)>15*60000)facts.issues.push('POST_SALE_VERIFICATION_TIMEOUT');
  const factsHash=fingerprint(facts);
  const row:SaleOfficeRecord={id:saleOfficeKey(candidateId),candidateId,state:SALE_OFFICE_ACTIVE,receivedAt:old?.receivedAt??c.receivedAt,updatedAt:now,version:randomUUID(),nextAt:Date.now()+60000,pendingSince,guards,facts,factsHash};
  try{await db.send(new PutCommand({TableName:table,Item:row,ConditionExpression:old?'#v=:v':'attribute_not_exists(id)',...(old?{ExpressionAttributeNames:{'#v':'version'},ExpressionAttributeValues:{':v':old.version}}:{})}));}
  catch(e){if((e as Error).name!=='ConditionalCheckFailedException')throw e;}
 }
 async function recover(deadline:number){
  // Cursor rotation prevents an unresolved first page starving other sales.
  const cursor=await read<{cursor?:QueryCommandInput['ExclusiveStartKey']}>(table,{id:'OFFICE_SALE_CURSOR'});
  const page=await db.send(new QueryCommand({TableName:table,IndexName:'ByState',KeyConditionExpression:'#s=:s',ExpressionAttributeNames:{'#s':'state'},ExpressionAttributeValues:{':s':SALE_OFFICE_ACTIVE},Limit:10,ExclusiveStartKey:cursor?.cursor}));
  let consumed=0,lastHandled:QueryCommandInput['ExclusiveStartKey'];
  for(const row of page.Items??[]){
   if(Date.now()>deadline)break;
   try{
    const current=await get(String(row.candidateId));
    if(current?.state===SALE_OFFICE_ACTIVE&&current.nextAt<=Date.now())await refresh(current.candidateId);
   }catch{console.warn('SALE_OFFICE_RECORD_RECHECK_REQUIRED')}
   consumed++;lastHandled={id:row.id,state:row.state,receivedAt:row.receivedAt};
  }
  const nextCursor=consumed===(page.Items??[]).length?page.LastEvaluatedKey:lastHandled??cursor?.cursor;
  await db.send(new PutCommand({TableName:table,Item:{id:'OFFICE_SALE_CURSOR',...(nextCursor?{cursor:nextCursor}:{})}}));
 }
 return {refresh,recover};
}
