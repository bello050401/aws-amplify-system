import 'server-only';
import {createHash} from 'node:crypto';
import {BatchGetCommand,GetCommand,PutCommand} from '@aws-sdk/lib-dynamodb';
import {inventoryDdb,inventoryTable} from '@/lib/inventory/categoryPersistence';
import {ECONVENI_WORKFLOW_TABLE as table} from './econveni/runtimeStore';
import {wholesaleFinishKey} from './wholesaleFinishCore';
import {parseWholesaleRecovery,wholesaleRecovery,type WholesaleRecovery} from './wholesaleRecovery';
import type {WholesaleSaveRequest,WholesaleSaveResult} from './wholesale';

type Result=WholesaleSaveResult['results'][number];
export type WholesaleJournalItem={id:string;state:'unsent'|'unconfirmed'|'processing'|Result['status'];result?:Result;updatedAt:string};
type Journal={pk:string;actor:string;fingerprint:string;recovery:WholesaleRecovery;importedAt:string;submittedAt:string;journalVersion:1;journalRevision:number;journalItems:WholesaleJournalItem[]};
export class WholesaleJournalUnconfirmed extends Error {}
const sameRequest=(a:WholesaleSaveRequest,b:WholesaleSaveRequest)=>JSON.stringify([a.mutationId,a.snapshotVersion,a.items.map(i=>[i.id,i.expectedUpdatedAt,i.quantity])])===JSON.stringify([b.mutationId,b.snapshotVersion,b.items.map(i=>[i.id,i.expectedUpdatedAt,i.quantity])]);
async function batch(tableName:string,keys:Record<string,string>[],projection:string){
 const rows:Record<string,unknown>[]=[];
 for(let offset=0;offset<keys.length;offset+=100){let remaining=keys.slice(offset,offset+100);for(let attempt=0;remaining.length&&attempt<4;attempt++){
  const response=await inventoryDdb.send(new BatchGetCommand({RequestItems:{[tableName]:{Keys:remaining,ConsistentRead:true,ProjectionExpression:projection,...(projection.includes('#n')?{ExpressionAttributeNames:{'#n':'name'}}:{})}}}));
  rows.push(...response.Responses?.[tableName]??[]);remaining=(response.UnprocessedKeys?.[tableName]?.Keys??[]) as Record<string,string>[];
 }if(remaining.length)throw new WholesaleJournalUnconfirmed('元の受付情報を確認できないため、新しい処理を開始していません。');}
 return rows;
}
/** Every caller, including older Web/mobile builds, enters here before any
 * inventory write, external preview/STOP, photo copy or SKU allocation. */
export async function beginWholesaleRequest(actor:string,request:WholesaleSaveRequest,authorize:()=>Promise<boolean>,resumeOnly=false){
 if(!actor||!await authorize())throw new WholesaleJournalUnconfirmed('依頼したアカウントの編集権限を確認できません。処理は開始していません。');
 let pk='ECONVENI#WHOLESALE_SELECTION#'+encodeURIComponent(actor)+'#'+request.mutationId;
 const read=async()=>(await inventoryDdb.send(new GetCommand({TableName:table,Key:{pk},ConsistentRead:true}))).Item as Journal|undefined;
 const verify=(value:Journal)=>{
  const recovery=parseWholesaleRecovery(JSON.stringify(value.recovery),actor);
  const matching=recovery&&(sameRequest(recovery.request,request)||resumeOnly&&request.items.length===1&&recovery.request.mutationId===request.mutationId&&recovery.request.snapshotVersion===request.snapshotVersion&&request.items.every(selected=>recovery.request.items.some(item=>item.id===selected.id&&item.expectedUpdatedAt===selected.expectedUpdatedAt&&item.quantity===selected.quantity)));
  if(value.actor!==actor||!matching)throw new WholesaleJournalUnconfirmed('同じ受付番号に別の選択内容があります。元の受付を確認してください。');
  if(value.journalVersion===1&&(!Number.isSafeInteger(value.journalRevision)||!Array.isArray(value.journalItems)||value.journalItems.length!==recovery!.request.items.length||value.journalItems.some((item,index)=>item.id!==recovery!.request.items[index].id||!['unsent','unconfirmed','processing','saved','already','failed','unknown'].includes(item.state)||['saved','already','failed','unknown'].includes(item.state)&&(!item.result||item.result.id!==item.id||item.result.status!==item.state))))throw new WholesaleJournalUnconfirmed('受付の処理記録を確認できません。新しい処理を開始していません。');
  return value;
 };
 let current=await read();if(current)verify(current);
 // A one-item server rescue must not claim to be the full historic batch when
 // no complete selection was captured. A later full import keeps its own key.
 if(!current&&resumeOnly){pk='ECONVENI#WHOLESALE_RESUME_SELECTION#'+encodeURIComponent(actor)+'#'+request.mutationId+'#'+request.items[0].id;current=await read();if(current)verify(current);}
 if(current?.journalVersion!==1){
  const fullRequest=current?.recovery.request??request;
  const splitIds=fullRequest.items.map(selected=>{const digest=createHash('sha256').update(fullRequest.mutationId+':'+selected.id).digest('hex');return [digest.slice(0,8),digest.slice(8,12),digest.slice(12,16),digest.slice(16,20),digest.slice(20,32)].join('-');});
  // Exact legacy receipt keys distinguish an untouched item from an earlier
  // interrupted operation. No client-supplied success is promoted to proof.
  const [stock,history,finishes]=await Promise.all([
   batch(inventoryTable('Inventory'),fullRequest.items.map(i=>({id:i.id})),'id,#n,displayId,quantity,updatedAt'),
   batch(inventoryTable('InventoryHistory'),splitIds.flatMap(id=>[{id:'STOCK_SPLIT:'+id},{id:'WHOLESALE_CATEGORY:'+id}]),'id'),
   batch(table,fullRequest.items.map(i=>({pk:wholesaleFinishKey({inventoryId:i.id,inventoryVersion:i.expectedUpdatedAt})})),'pk'),
  ]);
  const at=new Date().toISOString(),recovery=current?.recovery??wholesaleRecovery(fullRequest,stock.map(row=>({...row,name:typeof row.name==='string'?row.name:String(row.id),displayId:typeof row.displayId==='string'?row.displayId:String(row.id)})) as WholesaleRecovery['rows'],actor);
  const next:Journal={...current,pk,actor,fingerprint:current?.fingerprint??createHash('sha256').update(JSON.stringify(recovery.request)).digest('hex'),recovery,importedAt:current?.importedAt??at,submittedAt:at,journalVersion:1,journalRevision:1,journalItems:fullRequest.items.map((item,index)=>({id:item.id,state:history.some(row=>row.id==='STOCK_SPLIT:'+splitIds[index]||row.id==='WHOLESALE_CATEGORY:'+splitIds[index])||finishes.some(row=>row.pk===wholesaleFinishKey({inventoryId:item.id,inventoryVersion:item.expectedUpdatedAt}))?'unconfirmed':'unsent',updatedAt:at}))};
  if(!await authorize())throw new WholesaleJournalUnconfirmed('編集権限が変わったため、処理を開始していません。');
  try{await inventoryDdb.send(new PutCommand({TableName:table,Item:next,ConditionExpression:current?'actor=:a AND fingerprint=:f AND attribute_not_exists(journalVersion)':'attribute_not_exists(pk)',...(current?{ExpressionAttributeValues:{':a':actor,':f':current.fingerprint}}:{})}));current=next;}
  catch{const saved=await read();if(!saved||verify(saved).journalVersion!==1)throw new WholesaleJournalUnconfirmed('全件の受付記録を保存できないため、在庫・販売先の処理を開始していません。');current=saved;}
 }
 let journal=verify(current!);
 async function mutate(change:(prior:Journal)=>Journal){
  for(let attempt=0;attempt<3;attempt++){
   const changed=change(journal);if(changed===journal)return journal;
   const next={...changed,journalRevision:journal.journalRevision+1};
   try{await inventoryDdb.send(new PutCommand({TableName:table,Item:next,ConditionExpression:'actor=:a AND fingerprint=:f AND journalRevision=:r',ExpressionAttributeValues:{':a':actor,':f':journal.fingerprint,':r':journal.journalRevision}}));journal=next;return journal;}
   catch(error){const fresh=await read();if(!fresh)throw new WholesaleJournalUnconfirmed('受付記録を確認できません。次の商品は処理していません。');verify(fresh);if(JSON.stringify(fresh.journalItems)===JSON.stringify(next.journalItems)){journal=fresh;return journal;}journal=fresh;if(!(error instanceof Error)||error.name!=='ConditionalCheckFailedException')throw new WholesaleJournalUnconfirmed('受付記録を更新できません。次の商品は処理していません。');}
  }
  throw new WholesaleJournalUnconfirmed('別の確認と重なっています。同じ受付の結果を確認してください。');
 }
 return {
  before:async(id:string)=>{const updated=await mutate(prior=>{const previous=prior.journalItems.find(item=>item.id===id)!;if(previous.state==='saved'||previous.state==='already')return prior;return {...prior,journalItems:prior.journalItems.map(item=>item.id===id?{id,state:'processing' as const,updatedAt:new Date().toISOString()}:item)};});const item=updated.journalItems.find(item=>item.id===id)!;return item.state==='saved'||item.state==='already'?item.result:null;},
  complete:async(result:Result)=>{const updated=await mutate(prior=>{const previous=prior.journalItems.find(item=>item.id===result.id)!;if((previous.state==='saved'||previous.state==='already')&&result.status!=='saved'&&result.status!=='already')return prior;return {...prior,journalItems:prior.journalItems.map(item=>item.id===result.id?{id:item.id,state:result.status,result,updatedAt:new Date().toISOString()}:item)};});return updated.journalItems.find(item=>item.id===result.id)!.result!;},
 };
}
