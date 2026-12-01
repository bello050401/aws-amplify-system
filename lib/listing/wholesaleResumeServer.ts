import 'server-only';
import {BatchGetCommand,GetCommand,ScanCommand,type ScanCommandInput} from '@aws-sdk/lib-dynamodb';
import {inventoryDdb,inventoryTable,getInventoryRaw} from '@/lib/inventory/categoryPersistence';
import {ECONVENI_WORKFLOW_TABLE} from './econveni/runtimeStore';
import {wholesaleFinishFingerprint,wholesaleFinishKey,type WholesaleFinishReceipt} from './wholesaleFinishCore';
import {saveWholesale} from './wholesaleServer';
import type {InventoryRole} from '@/lib/amplify/requireInventoryUser';
import type {WholesaleResumeList,WholesaleResumeResult} from './wholesaleResume';

const keyPattern=/^ECONVENI#WHOLESALE_FINISH#[a-zA-Z0-9-]{8,80}#[a-f0-9]{64}$/;
function allowed(role:InventoryRole,owner:string,receipt:WholesaleFinishReceipt){return !!owner&&(role==='ADMIN'||role==='EDITOR'&&receipt.actor===owner);}
function valid(receipt:WholesaleFinishReceipt|undefined):receipt is WholesaleFinishReceipt{
 return !!receipt&&typeof receipt.actor==='string'&&!!receipt.actor&&typeof receipt.inventoryVersion==='string'&&Number.isFinite(Date.parse(receipt.inventoryVersion))&&typeof receipt.mutationId==='string'&&typeof receipt.snapshotVersion==='string'&&receipt.quantity===1&&['PENDING','DONE','REJECTED'].includes(receipt.state)&&keyPattern.test(receipt.pk)&&receipt.pk===wholesaleFinishKey(receipt)&&receipt.fingerprint===wholesaleFinishFingerprint(receipt)&&Array.isArray(receipt.targets)&&receipt.targets.length>0&&receipt.targets.every(t=>t&&['BASE','MERCARI_SHOPS','YAHOO'].includes(t.channel)&&typeof t.listingId==='string'&&!!t.listingId&&typeof t.productId==='string'&&!!t.productId);
}
export async function loadWholesaleResumptions(role:InventoryRole,owner:string):Promise<WholesaleResumeList>{
 if(!owner||!['ADMIN','EDITOR'].includes(role))return {items:[],hasMore:false};
 const receipts:WholesaleFinishReceipt[]=[];let cursor:ScanCommandInput['ExclusiveStartKey'];
 // The workflow table has a single partition key and no actor/state index.
 // Bound discovery, project only receipt fields, and never scan Inventory.
 for(let page=0;page<20;page++){
  const response=await inventoryDdb.send(new ScanCommand({TableName:ECONVENI_WORKFLOW_TABLE,ConsistentRead:true,Limit:250,ExclusiveStartKey:cursor,
   FilterExpression:'begins_with(pk,:prefix) AND #s=:pending'+(role==='ADMIN'?'':' AND actor=:owner'),ExpressionAttributeNames:{'#s':'state'},ExpressionAttributeValues:{':prefix':'ECONVENI#WHOLESALE_FINISH#',':pending':'PENDING',...(role==='ADMIN'?{}:{':owner':owner})},
   ProjectionExpression:'pk,inventoryId,inventoryVersion,mutationId,snapshotVersion,quantity,actor,fingerprint,revision,#s,updatedAt,targets'}));
  for(const row of response.Items??[]){const receipt=row as WholesaleFinishReceipt;if(valid(receipt)&&allowed(role,owner,receipt))receipts.push(receipt);}
  cursor=response.LastEvaluatedKey;if(!cursor||receipts.length>=100)break;
 }
 const selected=receipts.slice(0,100),table=inventoryTable('Inventory');
 const ids=[...new Set(selected.map(r=>r.inventoryId))];const inventory:Record<string,unknown>[]=[];
 if(ids.length){let keys=ids.map(id=>({id}));for(let attempt=0;keys.length&&attempt<4;attempt++){
  const response=await inventoryDdb.send(new BatchGetCommand({RequestItems:{[table]:{Keys:keys,ConsistentRead:true,ProjectionExpression:'id,#n,displayId,updatedAt,quantity,deletedAt,isDeleted,saleEndDate',ExpressionAttributeNames:{'#n':'name'}}}}));inventory.push(...response.Responses?.[table]??[]);keys=(response.UnprocessedKeys?.[table]?.Keys??[]) as {id:string}[];
 }if(keys.length)throw Error('保留中の商品名を取得できませんでした。再読み込みしてください。');}
 return {hasMore:!!cursor||receipts.length>100,items:selected.filter(receipt=>{const item=inventory.find(r=>r.id===receipt.inventoryId);return item?.updatedAt===receipt.inventoryVersion&&item?.quantity===1&&!item.deletedAt&&!item.isDeleted&&!item.saleEndDate;}).map(receipt=>{const item=inventory.find(r=>r.id===receipt.inventoryId);return {key:receipt.pk,inventoryId:receipt.inventoryId,name:typeof item?.name==='string'?item.name:'在庫情報を取得できない商品',displayId:typeof item?.displayId==='string'?item.displayId:receipt.inventoryId,quantity:receipt.quantity,updatedAt:receipt.updatedAt,channels:receipt.targets.map(t=>({channel:t.channel==='MERCARI_SHOPS'?'メルカリShops':t.channel==='YAHOO'?'ヤフオク':'BASE',state:t.done?'確認済み':t.attempted?'結果照合待ち':t.token?'停止前の確認済み':'準備待ち'}))};})};
}
export async function resumeWholesaleReceipt(role:InventoryRole,owner:string,key:unknown,authorize:()=>Promise<boolean>):Promise<WholesaleResumeResult>{
 if(!owner||!['ADMIN','EDITOR'].includes(role)||typeof key!=='string'||!keyPattern.test(key))throw Error('この受付を再確認する権限がありません。');
 const receipt=(await inventoryDdb.send(new GetCommand({TableName:ECONVENI_WORKFLOW_TABLE,Key:{pk:key},ConsistentRead:true}))).Item as WholesaleFinishReceipt|undefined;
 if(!valid(receipt)||!allowed(role,owner,receipt)||!await authorize())throw Error('この受付を再確認できません。ログインと元の受付を確認してください。');
 if(receipt.state==='PENDING'){const item=await getInventoryRaw(receipt.inventoryId);if(!item||item.updatedAt!==receipt.inventoryVersion||item.quantity!==1||item.deletedAt||item.isDeleted||item.saleEndDate)return {result:{id:receipt.inventoryId,status:'failed',message:'元の受付後に在庫が更新されたため、以前の販売停止は再開しません。現在の在庫と直近の結果を確認してください。'}};}
 // All immutable fields come from the server receipt. A different signed-in
 // administrator may authorize recovery without becoming its original actor.
 const response=await saveWholesale(role,receipt.actor,{mutationId:receipt.mutationId,snapshotVersion:receipt.snapshotVersion,items:[{id:receipt.inventoryId,expectedUpdatedAt:receipt.inventoryVersion,quantity:receipt.quantity}]},authorize,{resumeOnly:true});
 const result=response.results.find(r=>r.id===receipt.inventoryId);
 if(!result)throw Error('受付の結果を確認できません。同じ受付から再確認してください。');
 return {result};
}
