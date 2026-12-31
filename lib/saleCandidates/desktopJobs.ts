import {reviewSaleBinding} from '../listing/econveni/saleAdjustment';
import {MANUAL_EXCLUDED_ORDERS} from './desktopPreflight.mjs';
import {readSaleStock} from './saleStockServer';
import 'server-only';
import {GetCommand} from '@aws-sdk/lib-dynamodb';
import {getInventoryRaw,inventoryTable} from '../inventory/categoryPersistence';
import {econveniDatabase,ECONVENI_WORKFLOW_TABLE} from '../listing/econveni/runtimeStore';
import {createDesktopJobStore} from './desktopJobStore';
import {publishDesktopReceiptWake} from './desktopWakeServer';
import type {SaleCandidate} from './model';
import type {DesktopRequest} from './desktopJobModel';
import {candidateStore,candidateConfig} from '@/lib/saleCandidates/store';
import {desktopImageKeys} from './desktopImages';
import {settledYahooContinuation} from './yahooSettlementContinuationServer';
import {desktopCausalSnapshotMatches,type DesktopJob} from './desktopJobModel';
import {canReuseMercariIdentification,completedDesktopStockReceipt,desktopSuccessorWakeWrites,type DesktopSuccessor} from './desktopCompletion';
import {postSaleJobId} from './postSaleQueueCore';
import {canContinueDesktopInventory,desktopInventoryFingerprint} from './desktopInventoryContinuation';
export {desktopImageKeys} from './desktopImages';

export const desktopJobs=createDesktopJobStore(econveniDatabase,ECONVENI_WORKFLOW_TABLE);
/** Metadata hold only: an existing manual sale is never converted into a new stock/EC command. */
export async function holdRecordedMercariIdentification(c:SaleCandidate){
 return desktopJobs.holdRecordedSale(desktopJobs.id({purpose:'IDENTIFY_SALE',candidateId:c.id,externalId:'ORDER:'+c.orderId}));
}
export async function resolveMercariSale(c:SaleCandidate):Promise<{status:'DONE'|'WAIT'|'REVIEW';nextAt?:number;reason?:string}> {
 if(c.externalListingId)return {status:'DONE'};
 const data=c as SaleCandidate&{mercariOrderUrl?:string;mercariShopId?:string};
 if(c.channel!=='MERCARI'||c.source!=='GMAIL'||!c.senderAuthenticated||!data.mercariOrderUrl||!data.mercariShopId||!c.orderId||c.quantity===null||c.unitPrice===null)return {status:'REVIEW',reason:'MERCARI_ORDER_CONTEXT_REQUIRED'};
 let url:URL;try{url=new URL(data.mercariOrderUrl);}catch{return {status:'REVIEW'};}
 if(url.origin!=='https://mercari-shops.com'||url.pathname!==`/seller/shops/${data.mercariShopId}/orders/${c.orderId.replace(/^order_/,'')}`||url.search||url.hash)return {status:'REVIEW',reason:'MERCARI_ORDER_URL_INVALID'};
 const {job,matches}=await desktopJobs.ensure({purpose:'IDENTIFY_SALE',candidateId:c.id,inventoryId:'UNRESOLVED',inventoryVersion:'UNRESOLVED',externalId:'ORDER:'+c.orderId,title:c.name,imageKeys:[],orderId:c.orderId,orderLineId:c.orderLineId??'',orderUrl:data.mercariOrderUrl,shopId:data.mercariShopId,soldQuantity:c.quantity,unitPrice:c.unitPrice});
 const notified=!matches||await publishDesktopReceiptWake(job.id);
 return !matches||job.state==='ATTENTION'?{status:'REVIEW',reason:job.lastIssue?job.reason:'MERCARI_IDENTIFICATION_REVIEW'}:job.state==='COMPLETE'?{status:'DONE'}:{status:'WAIT',nextAt:notified&&job.state==='WAITING'?job.nextAt:Date.now()+60000};
}
export async function verifyMercariSale(c:SaleCandidate,inventory:Record<string,unknown>):Promise<{status:'DONE'|'WAIT'|'REVIEW';nextAt?:number}> {
 if(c.channel!=='MERCARI'||!c.externalListingId||!c.orderId||!inventory.updatedAt)return {status:'REVIEW'};
 const request:DesktopRequest={purpose:'VERIFY_SALE',candidateId:c.id,inventoryId:String(inventory.id??''),inventoryVersion:String(inventory.updatedAt),externalId:c.externalListingId,title:String(inventory.name??''),imageKeys:await desktopImageKeys(inventory),orderId:c.orderId,orderLineId:c.orderLineId??''};
 if(!request.imageKeys.length)return {status:'REVIEW'};
 if(c.mercariDesktopIdentity){
  const identified=await desktopJobs.get(c.mercariDesktopIdentity.jobId);
  if(canReuseMercariIdentification(c,inventory,request.imageKeys,identified,Date.now()))return {status:'DONE'};
 }
 const {job,matches}=await desktopJobs.ensure(request);
 const notified=!matches||await publishDesktopReceiptWake(job.id);
 return !matches||job.state==='ATTENTION'?{status:'REVIEW'}:job.state==='COMPLETE'?{status:'DONE'}:{status:'WAIT',nextAt:notified&&job.state==='WAITING'?job.nextAt:Date.now()+60000};
}
export async function desktopCompletionWakes(candidateId:string){
 const table=candidateConfig().tableName;
 const rows=await Promise.all(['AUTO:'+candidateId,postSaleJobId(candidateId)].map(async id=>(await econveniDatabase.send(new GetCommand({TableName:table,Key:{id},ConsistentRead:true}))).Item as DesktopSuccessor|undefined));
 return desktopSuccessorWakeWrites(candidateId,rows,table,Date.now());
}
/** Read-only timer preflight. It cannot create, claim, rebase, or execute a desktop job. */
export async function postSaleMercariComplete(input:{candidateId:string;inventoryId:string;inventoryVersion:string;externalId:string;title:string;targetQuantity:number;stockSnapshot?:import('./saleStock').SaleStockSnapshot},lateReceipt=false):Promise<boolean>{
 const [item,c]=await Promise.all([getInventoryRaw(input.inventoryId),candidateStore().get(input.candidateId)]);
 if(!item||item.updatedAt!==input.inventoryVersion||c?.state!=='DONE'||c.result?.sourceId!==input.inventoryId||!c.orderId)return false;
 const existing=await desktopJobs.get(desktopJobs.id({purpose:'STOCK',candidateId:input.candidateId,externalId:input.externalId}));
 const original=existing?.stockSnapshot;
 const current=await readSaleStock(item,c.result.remainingQuantity,input.stockSnapshot??original,lateReceipt?original:undefined,lateReceipt?c.result.soldId:undefined);
 if(current.quantity!==input.targetQuantity)return false;
 const stockSnapshot=original&&current.revalidatedFrom===original.fingerprint?original:current;
 const request:DesktopRequest={purpose:'STOCK',...input,stockSnapshot,imageKeys:await desktopImageKeys(item),orderId:c.orderId,orderLineId:c.orderLineId??'',inventoryFingerprint:desktopInventoryFingerprint(item)};
 const job=await desktopJobs.get(desktopJobs.id(request));
 if(job&&!job.inventoryFingerprint)delete request.inventoryFingerprint;
 if(job&&!job.stockSnapshot){if(c.result.remainingQuantity!==input.targetQuantity)return false;delete request.stockSnapshot;}
 if(completedDesktopStockReceipt(request,job))return true;
 if(job&&canContinueDesktopInventory(job,request,c,item))return completedDesktopStockReceipt(request,job,true);
 return !!job&&await canRebaseDesktopAfterYahooPayment(job,request)&&completedDesktopStockReceipt(request,job,true);
}
export async function postSaleMercari(input:{candidateId:string;inventoryId:string;inventoryVersion:string;externalId:string;title:string;targetQuantity:number;stockSnapshot?:import('./saleStock').SaleStockSnapshot}):Promise<{status:'DONE'|'WAIT'|'REVIEW'|'VERIFY_REQUIRED';nextAt?:number;message:string}> {
 const [item,candidate]=await Promise.all([getInventoryRaw(input.inventoryId),candidateStore().get(input.candidateId)]);
 if(!item||item.updatedAt!==input.inventoryVersion||candidate?.state!=='DONE'||candidate.result?.sourceId!==input.inventoryId||!candidate.orderId)return {status:'REVIEW',message:'在庫と注文の対応を確認してください。'};
 if(candidate.channel==='MERCARI'&&input.targetQuantity===0)return {status:'REVIEW',message:'売却元のメルカリShopsページは停止できません。'};
 const existing=await desktopJobs.get(desktopJobs.id({purpose:'STOCK',candidateId:input.candidateId,externalId:input.externalId}));
 const stockSnapshot=await readSaleStock(item,candidate.result.remainingQuantity,input.stockSnapshot??existing?.stockSnapshot);
 if(stockSnapshot.quantity!==input.targetQuantity)return {status:'REVIEW',message:'別の保管場所を含む在庫数が変更されています。確認をやり直してください。'};
 const images=await desktopImageKeys(item);
 if(!images.length)return {status:'REVIEW',message:'照合に使う在庫画像がありません。'};
 const request:DesktopRequest={purpose:'STOCK',...input,stockSnapshot,imageKeys:images,orderId:candidate.orderId,orderLineId:candidate.orderLineId??'',inventoryFingerprint:desktopInventoryFingerprint(item)};
 const previous=await desktopJobs.get(desktopJobs.id(request));
 // An old receipt has no historical fingerprint. Preserve its original hash;
 // never retrofit current stock as proof of what that receipt originally saw.
 if(previous&&!previous.inventoryFingerprint)delete request.inventoryFingerprint;
 if(previous&&!previous.stockSnapshot){if(candidate.result.remainingQuantity!==input.targetQuantity)return {status:'REVIEW',message:'旧受付の対象数量が異なります。変更済みか照合してから再確認してください。'};delete request.stockSnapshot;}
 let {job,matches}=await desktopJobs.ensure(request);
 if(!matches&&canContinueDesktopInventory(job,request,candidate,item)){
  if(job.state==='COMPLETE')return {status:'DONE',message:'同じ注文・商品・数量のPC確認記録を保持しています。'};
  job=await desktopJobs.rebase(job,request,{table:inventoryTable('Inventory'),id:request.inventoryId,version:request.inventoryVersion});matches=true;
 }
 if(!matches&&job.state!=='ATTENTION'&&await canRebaseDesktopAfterYahooPayment(job,request)){
  if(job.state==='COMPLETE')return {status:'DONE',message:'入金後も同じ注文のPC数量確認記録を保持しています。'};
  if(job.state==='WAITING'&&!job.writeStartedAt){job=await desktopJobs.rebase(job,request,{table:inventoryTable('Inventory'),id:request.inventoryId,version:request.inventoryVersion});matches=true;}
  else return {status:'WAIT',nextAt:Date.now()+60000,message:'入金前に開始したPC変更を再送せず、実際の数量を読み直します。'};
 }
 // One bounded recovery of a never-started availability request. Identity and target stay exact.
 if(!job.writeStartedAt&&job.state==='ATTENTION'&&job.reason==='DESKTOP_UNAVAILABLE'&&!(job.availabilityRetries?.length)&&!MANUAL_EXCLUDED_ORDERS.has(candidate.orderId)&&desktopCausalSnapshotMatches(job,{...request,stockSnapshot:job.stockSnapshot})){
  const expectedSource=candidate.result.quantityDeferred?candidate.result.sourceQuantity:candidate.result.sourceId===candidate.result.soldId?candidate.result.soldQuantity:candidate.result.remainingQuantity;
  if(item.quantity===expectedSource){
   const {remote}=await reviewSaleBinding(input.inventoryId);
   if(remote?.channels.MERCARI_SHOPS.listingId===input.externalId){
    const checks=(stockSnapshot.guards??stockSnapshot.members).filter(m=>m.id!==input.inventoryId).map(m=>({ConditionCheck:{TableName:inventoryTable('Inventory'),Key:{id:m.id},ConditionExpression:'updatedAt=:v',ExpressionAttributeValues:{':v':m.version}}}));
    job=await desktopJobs.retryAvailability(job.id,'sale-automation-recovery',{table:inventoryTable('Inventory'),id:input.inventoryId,version:input.inventoryVersion},checks,{...request,stockSnapshot,inventoryFingerprint:desktopInventoryFingerprint(item)});matches=true;
   }
  }
 }
 if(!matches||job.state==='ATTENTION')return {status:'REVIEW',message:'PC照合の対象または受付状態を確認してください。'};
 if(job.state==='COMPLETE')return {status:'DONE',message:'PC画面で商品名・画像と変更後の数量を確認しました。'};
 const notified=await publishDesktopReceiptWake(job.id);
 return {status:'WAIT',nextAt:notified&&job.state==='WAITING'?job.nextAt:Date.now()+60000,message:job.writeStartedAt?'前回の変更結果をPC画面で再確認します。変更操作は繰り返しません。':'同じ受付番号でPCの商品名・画像照合と数量変更を待っています。'};
}
export async function canRebaseDesktopAfterYahooPayment(job:DesktopJob,request:DesktopRequest):Promise<boolean>{
 return job.purpose==='STOCK'&&desktopCausalSnapshotMatches(job,request)&&await settledYahooContinuation(job.candidateId,job.inventoryId,job.inventoryVersion,job.targetQuantity!);
}
export async function refreshDesktopJobAfterYahooPayment(job:DesktopJob):Promise<DesktopJob>{
 job=await desktopJobs.age(job);
 if(job.purpose!=='STOCK'||job.writeStartedAt||job.state!=='WAITING')return job;
 const item=await getInventoryRaw(job.inventoryId);if(!item||item.updatedAt===job.inventoryVersion)return job;
 const request:DesktopRequest={...job,title:String(item.name),inventoryVersion:String(item.updatedAt),imageKeys:await desktopImageKeys(item),...(job.inventoryFingerprint?{inventoryFingerprint:desktopInventoryFingerprint(item)}:{})};
 const candidate=job.inventoryFingerprint?await candidateStore().get(job.candidateId):undefined;
 const allowed=canContinueDesktopInventory(job,request,candidate,item)||await canRebaseDesktopAfterYahooPayment(job,request);
 return allowed?desktopJobs.rebase(job,request,{table:inventoryTable('Inventory'),id:request.inventoryId,version:request.inventoryVersion}):job;
}

/** Only schedules existing unsent work; the subsequent worker revalidates inventory, EC binding and photos. */
export async function pendingDesktopStockRecovery(c:SaleCandidate):Promise<boolean>{
 if(c.state!=='DONE'||!c.result||MANUAL_EXCLUDED_ORDERS.has(c.orderId))return false;
 const plan=(await econveniDatabase.send(new GetCommand({TableName:ECONVENI_WORKFLOW_TABLE,Key:{pk:'SALE_EC#'+c.id},ConsistentRead:true}))).Item as import('./postSaleModel').PostSalePlan|undefined;
 const row=plan?.rows.find(r=>r.channel==='MERCARI_SHOPS'&&r.operation==='STOCK'&&r.state==='READY');
 if(!row||plan?.sourceId!==c.result.sourceId||row.targetQuantity===undefined)return false;
 const job=await desktopJobs.get(desktopJobs.id({purpose:'STOCK',candidateId:c.id,externalId:row.externalId}));
 return !!job&&job.purpose==='STOCK'&&['WAITING','ATTENTION'].includes(job.state)&&!job.writeStartedAt&&!(job.availabilityRetries?.length)&&job.candidateId===c.id&&job.inventoryId===c.result.sourceId&&job.externalId===row.externalId&&job.targetQuantity===row.targetQuantity&&job.orderId===c.orderId&&job.orderLineId===(c.orderLineId??'');
}
