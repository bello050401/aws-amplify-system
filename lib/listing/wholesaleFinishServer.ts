import 'server-only';
import {GetCommand,PutCommand} from '@aws-sdk/lib-dynamodb';
import {inventoryDdb,inventoryTable,getInventoryRaw,persistInventoryWithCategories,type InventoryTransaction} from '@/lib/inventory/categoryPersistence';
import {inventoryCategoryIds} from '@/lib/inventory/categories';
import {parseCustomFields,stringifyCustomFields} from '@/lib/inventory/customFieldsCodecCore';
import {ECONVENI_WORKFLOW_TABLE as table} from './econveni/runtimeStore';
import {readManualSync} from './econveni/manualSync';
import {manualLinkKey} from './econveni/manualSyncModel';
import {stopReceiptKey,type StopReceipt} from './econveni/manualStopCore';
import {readEconveniCatalog} from './econveni/runtimeStore';
import {getChannelListing} from './service';
import {stopListing} from './stopService';
import {manualLinkedStop} from './econveni/manualStop';
import {wholesaleResultWrite} from './wholesaleRecentCore';
import {readBaseItem,finishBaseManual} from './base/manualLifecycle';
import {stopWholesaleYahoo} from './wholesaleYahooStop';
import {automaticYahooStopKey} from '@/lib/saleCandidates/automaticYahooStopCore';
import {createHash,randomUUID} from 'node:crypto';
import {wholesaleOnlyCategories} from './wholesaleCategories';
import {finishWholesale,wholesaleFinishKey,WholesaleFinishUnconfirmed,type WholesaleFinishIdentity,type WholesaleFinishReceipt,type WholesaleFinishTarget} from './wholesaleFinishCore';

export const readWholesaleFinish=async(identity:Pick<WholesaleFinishIdentity,'inventoryId'|'inventoryVersion'>)=>(await inventoryDdb.send(new GetCommand({TableName:table,Key:{pk:wholesaleFinishKey(identity)},ConsistentRead:true}))).Item as WholesaleFinishReceipt|undefined;
const get=async(pk:string)=>(await inventoryDdb.send(new GetCommand({TableName:table,Key:{pk},ConsistentRead:true}))).Item;
export async function finishWholesaleStock(identity:WholesaleFinishIdentity,targets:WholesaleFinishTarget[],wholesaleId:string,normalSaleIds:string[],authorize:()=>Promise<boolean>){
 async function commit(old:WholesaleFinishReceipt|null,next:WholesaleFinishReceipt){const updated={...next,revision:(old?.revision??0)+1,updatedAt:new Date().toISOString()};await inventoryDdb.send(new PutCommand({TableName:table,Item:updated,ConditionExpression:old?'revision=:r AND fingerprint=:f':'attribute_not_exists(pk)',...(old?{ExpressionAttributeValues:{':r':old.revision,':f':old.fingerprint}}:{})}));return updated;}
 async function check(receipt:WholesaleFinishReceipt,proofs=false){
  if(!await authorize())throw Error('依頼したアカウントの編集権限がありません。');
  const [item,flows]=await Promise.all([getInventoryRaw(identity.inventoryId),readEconveniCatalog(identity.inventoryId)]);
  const manual=await readManualSync(identity.inventoryId,flows.flatMap(f=>f.save.productId?[f.save.productId]:[]));
  if(!item||item.updatedAt!==identity.inventoryVersion||item.quantity!==1||identity.quantity!==1||item.isDeleted||item.deletedAt||item.saleEndDate||item.listingPartition==='MERGED'||item.outboundBatchId||item.outboundArrivalBatchId)throw Error('在庫または数量が更新されています。業者間処理の結果を確認してください。');
  if(!manual.snapshot||receipt.revision===0&&manual.snapshot.version!==identity.snapshotVersion)throw Error('eコンビニの同期情報が変わりました。前回処理の結果を確認してください。');
  // Once the immutable receipt exists, a refresh showing our own stopped
  // targets is legitimate. Replacement IDs or extra active targets are not.
  const observed=manual.snapshot.products.flatMap(p=>(['BASE','MERCARI_SHOPS','YAHOO'] as const).flatMap(channel=>p.channels[channel].state==='ACTIVE'?[{channel,productId:p.productId,listingId:p.channels[channel].listingId}]:[]));
  if(observed.some(t=>!receipt.targets.some(r=>r.channel===t.channel&&r.productId===t.productId&&r.listingId===t.listingId)))throw Error('販売先の出品番号が変わっています。');
  const checks:InventoryTransaction=[{ConditionCheck:{TableName:table,Key:{pk:'ECONVENI#OBSERVED_CATALOG'},ConditionExpression:'#v=:v',ExpressionAttributeNames:{'#v':'version'},ExpressionAttributeValues:{':v':manual.snapshot.version}}}];
  for(const target of receipt.targets){
   const link=manual.links.find(l=>!l.disabled&&l.productId===target.productId),flow=flows[0];
   const product=manual.snapshot.products.find(p=>p.productId===target.productId),state=product?.channels[target.channel];
   if(target.linkRevision!==undefined&&(!link||link.revision!==target.linkRevision||manualLinkKey(link)!==target.linkKey)||target.workflowFingerprint!==undefined&&flow?.save.fingerprint!==target.workflowFingerprint)throw Error('受付時の紐付けが変更されています。');
   if(!product||product.inventoryMarker&&product.inventoryMarker!==identity.inventoryId||state?.listingId&&state.listingId!==target.listingId||!target.token&&!target.done&&state?.state!=='ACTIVE')throw Error('販売先の出品番号が変わっています。');
   if(link){if(link.productId!==target.productId||link.baseline[target.channel].listingId&&link.baseline[target.channel].listingId!==target.listingId)throw Error('販売先の紐付けが変わっています。');
    if(!checks.some(c=>c.ConditionCheck?.Key?.pk===manualLinkKey(link)))checks.push({ConditionCheck:{TableName:table,Key:{pk:manualLinkKey(link)},ConditionExpression:'revision=:r AND productId=:p AND (attribute_not_exists(disabled) OR disabled=:no)',ExpressionAttributeValues:{':r':link.revision,':p':target.productId,':no':false}}});
    if(!checks.some(c=>c.ConditionCheck?.Key?.pk==='ECONVENI#MANUAL_OWNER#'+target.productId))checks.push({ConditionCheck:{TableName:table,Key:{pk:'ECONVENI#MANUAL_OWNER#'+target.productId},ConditionExpression:'inventoryId=:id',ExpressionAttributeValues:{':id':identity.inventoryId}}});
   }else if(flow?.save.productId!==target.productId||target.channel!=='BASE'&&flow.channels[target.channel].listingId!==target.listingId)throw Error('販売先の紐付けが変わっています。');
   if(!proofs)continue;
   const stopped=await get(stopReceiptKey(identity.inventoryId,target.channel)) as StopReceipt|undefined;
   // Manual receipts, native workflow and native BASE records each retain their
   // own concurrency/version fence until the stock commit.
   if(stopped?.state==='DONE'&&stopped.productId===target.productId&&stopped.listingId===target.listingId){checks.push({ConditionCheck:{TableName:table,Key:{pk:stopped.pk},ConditionExpression:'revision=:r AND #s=:done',ExpressionAttributeNames:{'#s':'state'},ExpressionAttributeValues:{':r':stopped.revision,':done':'DONE'}}});}
   else if(target.channel==='YAHOO'){
    const candidateId=createHash('sha256').update(JSON.stringify([receipt.pk,receipt.fingerprint])).digest('hex'),pk=automaticYahooStopKey({candidateId,inventoryId:identity.inventoryId,inventoryVersion:identity.inventoryVersion,externalId:target.listingId,purpose:'WHOLESALE'}),yahoo=await get(pk);
    if(yahoo?.state!=='DONE'||yahoo.externalId!==target.listingId||yahoo.productId!==target.productId)throw Error('ヤフオクの取消結果が未確認です。');
    checks.push({ConditionCheck:{TableName:table,Key:{pk},ConditionExpression:'revision=:r AND #s=:done',ExpressionAttributeNames:{'#s':'state'},ExpressionAttributeValues:{':r':yahoo.revision,':done':'DONE'}}});
   }else if(target.channel==='MERCARI_SHOPS'){
    const channel=flow?.channels.MERCARI_SHOPS;
    if(flow?.save.productId!==target.productId||channel?.state!=='SUCCEEDED'||channel.operation!=='STOP'||channel.remoteStatus!=='INACTIVE'||channel.listingId!==target.listingId)throw Error('メルカリShopsの削除結果が未確認です。');
   }
   const native=target.channel==='YAHOO'?null:await getChannelListing(identity.inventoryId,target.channel);
   if(native){
    if(native.externalListingId&&native.externalListingId!==target.listingId||native.status==='PUBLISHING'||target.channel==='BASE'&&native.status!=='PAUSED')throw Error('販売先の処理結果が変わっています。');
    checks.push({ConditionCheck:{TableName:inventoryTable('ChannelListing'),Key:{id:native.id},ConditionExpression:'updatedAt=:v',ExpressionAttributeValues:{':v':native.updatedAt}}});
   }else if(target.channel==='BASE'&&stopped?.state!=='DONE')throw Error('BASEの停止結果が未確認です。');
  }
  const flow=flows[0],pk='ECONVENI#INVENTORY#'+identity.inventoryId;
  checks.push({ConditionCheck:{TableName:table,Key:{pk},...(flow?{ConditionExpression:'revision=:r',ExpressionAttributeValues:{':r':flow.revision}}:{ConditionExpression:'attribute_not_exists(pk)'})}});
  return {item,checks};
 }
 return finishWholesale(identity,targets,{
  read:async()=>await readWholesaleFinish(identity)??null,
  check:async receipt=>{await check(receipt);},
  commit,
  refreshPrepared:async(target,receipt)=>{
   // Only an unused manual READY preview can expire. Native/Yahoo tokens keep
   // their own execution rules. Never replace a pending or completed send.
   if(!target.token?.startsWith('MSTOP.')||target.attempted||target.done||target.claimToken)return null;
   await check(receipt);
   const manual=await get(stopReceiptKey(identity.inventoryId,target.channel)) as StopReceipt|undefined;
   if(!manual||manual.state!=='READY'||'MSTOP.'+manual.token!==target.token||manual.actor!==identity.actor||manual.inventoryId!==identity.inventoryId||manual.inventoryVersion!==identity.inventoryVersion||manual.productId!==target.productId||manual.listingId!==target.listingId||manual.channel!==target.channel||target.linkRevision!==undefined&&manual.linkRevision!==target.linkRevision)throw new WholesaleFinishUnconfirmed(target.channel+'：前回の停止受付が更新されています。停止は再送せず、元の受付の結果を確認してください。');
   if(manual.expiresAt>Date.now()+30000)return null;
   const review=await manualLinkedStop(identity.inventoryId,target.channel,identity.actor,undefined,undefined,{productId:target.productId,listingId:target.listingId},undefined,false,{token:manual.token,revision:manual.revision,actor:manual.actor});
   await check(receipt);
   if(!review)throw new WholesaleFinishUnconfirmed(target.channel+'：停止対象の紐付けが変わっています。元の受付を確認してください。');
   if(review.status!=='READY'&&review.status!=='DONE')throw new WholesaleFinishUnconfirmed(target.channel+'：'+review.message+' 元の受付を保持しています。');
   return review;
  },
  review:async(target,receipt,reconcileOnly,beforeSend)=>{
   if(target.channel==='YAHOO')return stopWholesaleYahoo(target,receipt,reconcileOnly,authorize,beforeSend);
   if(target.channel==='BASE'){
    const native=await getChannelListing(identity.inventoryId,'BASE');
    if(native?.externalListingId===target.listingId){
     const actual=await readBaseItem(target.listingId);
     if(!actual.visible){
      if(native.status==='PUBLISHING'){
       if(!target.claimToken||native.lastError!==target.claimToken)throw Error('BASEの前回操作の確認が必要です。別の処理の受付は解除しません。');
       await finishBaseManual(native,target.claimToken,{status:'PAUSED'});
      }
      return {inventoryId:identity.inventoryId,channel:'BASE',operation:'STOP',status:'DONE',title:actual.title,message:'同じBASE商品の非公開を確認しました。停止を再送していません。'};
     }
    }
   }
   if(target.channel==='BASE'&&target.token&&!reconcileOnly&&!target.claimToken){
    const claimToken='EC_MANUAL:'+randomUUID();
    const updated=await commit(receipt,{...receipt,targets:receipt.targets.map(t=>t.channel==='BASE'?{...t,claimToken}:t)});
    Object.assign(receipt,updated);target={...target,claimToken};
   }
   const guard={claimToken:target.claimToken,checks:async()=>{const checked=await check(receipt);return [...checked.checks.filter(c=>c.ConditionCheck?.Key?.pk!=='ECONVENI#INVENTORY#'+identity.inventoryId),
    {ConditionCheck:{TableName:inventoryTable('Inventory'),Key:{id:identity.inventoryId},ConditionExpression:'updatedAt=:v AND quantity=:q AND attribute_not_exists(deletedAt) AND attribute_not_exists(outboundBatchId) AND attribute_not_exists(outboundArrivalBatchId)',ExpressionAttributeValues:{':v':identity.inventoryVersion,':q':1}}},
    {ConditionCheck:{TableName:table,Key:{pk:receipt.pk},ConditionExpression:'revision=:r AND fingerprint=:f AND #s=:p',ExpressionAttributeNames:{'#s':'state'},ExpressionAttributeValues:{':r':receipt.revision,':f':receipt.fingerprint,':p':'PENDING'}}},
   ] as InventoryTransaction;},beforeSend:async()=>{await check(receipt);await beforeSend?.();}};
   return stopListing(identity.inventoryId,target.channel,identity.actor,target.token,{productId:target.productId,listingId:target.listingId},guard,reconcileOnly);
  },
  finish:async receipt=>{
   const {item,checks}=await check(receipt,true),stamp=new Date(Math.max(Date.now(),Date.parse(identity.inventoryVersion)+1)).toISOString();
   const done={...receipt,state:'DONE' as const,revision:receipt.revision+1,updatedAt:stamp,resultUpdatedAt:stamp};
   const saved=await persistInventoryWithCategories({id:identity.inventoryId,categoryIds:wholesaleOnlyCategories(inventoryCategoryIds(item),wholesaleId,normalSaleIds),customFields:stringifyCustomFields({...parseCustomFields(item.customFields),__belloWholesaleOnly:true}),listUpdatedAt:stamp,updatedBy:identity.actor},identity.inventoryVersion,{current:item,history:{source:'業者間確定（販売停止確認済み）',actor:identity.actor,operationId:identity.mutationId,blockedReason:'販売先の停止・削除と連動しています。通常の在庫編集の「戻る」では取り消せません。'},extraWrites:[...checks,wholesaleResultWrite(table,{actor:identity.actor,mutationId:identity.mutationId,receiptKey:receipt.pk,inventoryId:identity.inventoryId,name:item.name,displayId:item.displayId,quantity:identity.quantity,at:stamp,source:"finish"}),{Put:{TableName:table,Item:done,ConditionExpression:'revision=:r AND fingerprint=:f',ExpressionAttributeValues:{':r':receipt.revision,':f':receipt.fingerprint}}}]});
   return saved.updatedAt;
  },
 });
}
