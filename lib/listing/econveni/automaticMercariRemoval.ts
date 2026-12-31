import {requireUnsoldTarget} from './salePageProtection';
import 'server-only';
import {GetCommand} from '@aws-sdk/lib-dynamodb';
import {candidateStore} from '@/lib/saleCandidates/store';
import {getInventoryRaw} from '@/lib/inventory/categoryPersistence';
import {futureMercariRemoval} from '@/lib/saleCandidates/mercariRemovalPolicy';
import {desktopJobId} from '@/lib/saleCandidates/desktopJobModel';
import {stopListing} from '../stopService';
import {readManualSync} from './manualSync';
import {selectManualLink} from './manualSyncModel';
import {econveniStore,econveniDatabase as db,ECONVENI_WORKFLOW_TABLE as table} from './runtimeStore';
import {stopReceiptKey,type StopReceipt} from './manualStopCore';

export type MercariRemovalRequest={candidateId:string;inventoryId:string;inventoryVersion:string;externalId:string;productId:string;reconcileOnly?:boolean};
export type MercariRemovalResult={status:'DONE'|'WAIT'|'REVIEW'|'VERIFY_REQUIRED';message:string;nextAt?:number};
const unknown:MercariRemovalResult={status:'VERIFY_REQUIRED',message:'メルカリShopsの削除結果は未確認です。再送せず、同じ出品とeコンビニの親商品を確認してください。'};
const held:MercariRemovalResult={status:'REVIEW',message:'メルカリShopsの出品・親商品・売却通知を確認できないため保留しています。'};
/** Authorized future last-unit STOP only. The shared manual/native receipt reserves once and reconciles read-only. */
export async function automaticMercariRemoval(request:MercariRemovalRequest):Promise<MercariRemovalResult>{
 let attempted=false;
 const actor='BELLO_AUTO_MERCARI_REMOVAL:'+request.candidateId;
 try{
  const check=async()=>{
   const [candidate,item,manual,workflow,desktop]=await Promise.all([
    candidateStore().get(request.candidateId),getInventoryRaw(request.inventoryId),readManualSync(request.inventoryId),econveniStore(request.inventoryId).read(),
    db.send(new GetCommand({TableName:table,Key:{pk:'SALE_DESKTOP#'+desktopJobId({purpose:'STOCK',candidateId:request.candidateId,externalId:request.externalId})},ConsistentRead:true})),
   ]);
   if(!/^[a-f0-9]{64}$/.test(request.candidateId)||!request.externalId||!/^\d{1,15}$/.test(request.productId)||!item||item.isDeleted||item.deletedAt||item.updatedAt!==request.inventoryVersion||candidate?.state!=='DONE'||candidate.result?.sourceId!==request.inventoryId||candidate.result.remainingQuantity!==0||!futureMercariRemoval(candidate,process.env.MERCARI_SALE_REMOVAL_ENABLED_AT)||desktop.Item)throw Error('SALE_REMOVAL_NOT_AUTHORIZED');
   const link=selectManualLink(manual,request.inventoryId,'MERCARI_SHOPS');
   const productId=link?.productId??workflow?.save.productId;
   const listingId=link?.baseline.MERCARI_SHOPS.listingId??workflow?.channels.MERCARI_SHOPS.listingId;
   if(productId!==request.productId||listingId!==request.externalId)throw Error('SALE_BINDING_CHANGED');
  };
  await check();
  if(!request.reconcileOnly)await requireUnsoldTarget(request.inventoryId,'MERCARI_SHOPS',request.externalId);
  // An existing reserved receipt is always read back; a READY review alone does not prove a send.
  const receipt=(await db.send(new GetCommand({TableName:table,Key:{pk:stopReceiptKey(request.inventoryId,'MERCARI_SHOPS')},ConsistentRead:true}))).Item as StopReceipt|undefined;
  if(receipt&&receipt.state!=='READY'&&(receipt.productId!==request.productId||receipt.listingId!==request.externalId))return unknown;
  const reconcileOnly=request.reconcileOnly===true||!!receipt&&receipt.state!=='READY';
  const guard={checks:async()=>{await check();return [];},beforeSend:async()=>{await check();await requireUnsoldTarget(request.inventoryId,'MERCARI_SHOPS',request.externalId);attempted=true;}};
  const target={productId:request.productId,listingId:request.externalId};
  const review=await stopListing(request.inventoryId,'MERCARI_SHOPS',actor,undefined,target,guard,reconcileOnly);
  if(review.status==='WAIT')return {status:'WAIT',message:review.message,nextAt:review.nextAt};
  if(review.status==='DONE')return {status:'DONE',message:'メルカリShopsの停止とeコンビニ親商品の保持を確認しました。'};
  if(reconcileOnly)return unknown;
  if(review.status!=='READY'||!review.token)return held;
  // A failed or lost acknowledgement after durable reservation must never be sent again.
  attempted=true;
  const result=await stopListing(request.inventoryId,'MERCARI_SHOPS',actor,review.token,target,guard);
  if(result.status==='WAIT')return {status:'WAIT',message:result.message,nextAt:result.nextAt};
  return result.status==='DONE'?{status:'DONE',message:'メルカリShopsの停止とeコンビニ親商品の保持を確認しました。'}:unknown;
 }catch{return attempted||request.reconcileOnly?unknown:held;}
}
