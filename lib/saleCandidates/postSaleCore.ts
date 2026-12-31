import 'server-only';
import {recordedActor,recordedPair} from './recordedContinuation';
import {readYahooPublicSaleEvidence} from './yahooPublicSaleEvidence';
import {createHash,randomUUID} from 'node:crypto';
import {futureMercariRemoval} from './mercariRemovalPolicy';
import {GetCommand,PutCommand,ScanCommand,TransactWriteCommand} from '@aws-sdk/lib-dynamodb';
import {candidateStore} from '@/lib/saleCandidates/store';
import {getInventoryRaw, inventoryDdb, inventoryTable} from '@/lib/inventory/categoryPersistence';
import {econveniDatabase as db,ECONVENI_WORKFLOW_TABLE as table} from '@/lib/listing/econveni/runtimeStore';
import type {EcCatalog,EcReview} from '@/lib/listing/ecManagement';

import {getChannelListing} from '@/lib/listing/service';
import {readBaseItem,claimBaseManual,finishBaseManual} from '@/lib/listing/base/manualLifecycle';
import {setManualBaseStock} from '@/lib/listing/base/adapter';
import {reviewSaleBinding,reviewSaleAdjustment,executeSaleAdjustment,saleAdjustmentStarted} from '@/lib/listing/econveni/saleAdjustment';
import {stockCountTitle} from '@/lib/inventory/stockCountTitle';
import {inventoryCategoryIds} from '@/lib/inventory/categories';
import {listCategories} from '@/lib/inventory/queries';
import {UNLISTED_SALE_MARKETS} from '@/lib/inventory/soldOutInput';
import {verifyUnlistedSale} from '@/lib/inventory/unlistedSaleGuard';
import {settledYahooContinuation} from './yahooSettlementContinuationServer';
import type {EcChannel} from '@/lib/listing/ecManagement';
import type {PostSaleRow as Row,PostSalePlan} from './postSaleModel';
export type {PostSalePlan} from './postSaleModel';

export class PostSaleError extends Error { constructor(message:string){super(message);this.name='PostSaleError';} }

const channels=['BASE','MERCARI_SHOPS','YAHOO'] as const;
const yahooFeeHold='ヤフオクの手数料なし取消を確認できないため、自動停止を保留しています。ヤフオクで入札状況・手数料・停止結果を確認してください。売却登録は保存済みです。';
const fromMarket=(market:string):EcChannel|null=>{
 const name=market.normalize('NFKC').trim().toUpperCase();
 return /メルカリ|MERCARI/.test(name)?'MERCARI_SHOPS':/ヤフ|YAHOO/.test(name)?'YAHOO':/ベイス|BASE/.test(name)?'BASE':null;
};
async function findYahooSoldInventory(auctionId: string, sourceId: string) {
 const ids: string[] = [];
 let cursor: Record<string, unknown> | undefined;
 for (let page = 0; page < 30; page++) {
  const result = await inventoryDdb.send(new ScanCommand({
   TableName: inventoryTable('Inventory'), ConsistentRead: true, Limit: 1000,
   ExclusiveStartKey: cursor, ProjectionExpression: 'id',
   FilterExpression: 'externalProductId = :auction AND market = :market AND id <> :source AND (attribute_not_exists(deletedAt) OR deletedAt = :empty) AND (attribute_not_exists(isDeleted) OR isDeleted = :no OR isDeleted = :empty)',
   ExpressionAttributeValues: {':auction': auctionId, ':market': 'ヤフオク', ':source': sourceId, ':no': false, ':empty': null},
  }));
  for (const row of result.Items ?? []) if (typeof row.id === 'string') ids.push(row.id);
  if (ids.length > 1) return undefined;
  cursor = result.LastEvaluatedKey;
  if (!cursor) return ids.length === 1 ? getInventoryRaw(ids[0]) : undefined;
 }
 throw new PostSaleError('ヤフオクの売却記録を最後まで照合できませんでした。');
}

async function context(candidateId:string){
 const c=await candidateStore().get(candidateId);if(c?.state!=='DONE'||!c.result)throw new PostSaleError('売却登録を先に完了してください。');
 const sourceRead=getInventoryRaw(c.result.sourceId);
 const [source,storedSold]=await Promise.all([sourceRead,c.result.sourceId===c.result.soldId?sourceRead:getInventoryRaw(c.result.soldId)]);
 const auctionId = c.channel === 'YAHOO' && c.identifierType === 'AUCTION' &&
  c.orderId && (!c.externalListingId || c.externalListingId === c.orderId) ? c.orderId : undefined;
 const replacement = !storedSold && auctionId && source && !source.deletedAt && !source.isDeleted &&
  c.yahooPaymentState === 'APPLIED' && !c.result.quantityDeferred &&
  c.result.sourceId !== c.result.soldId && c.result.remainingQuantity > 0 &&
  source.quantity === c.result.remainingQuantity
  ? await findYahooSoldInventory(auctionId, source.id)
  : undefined;
 const sold = storedSold ?? replacement;
 if(!source||!sold||source.isDeleted||source.deletedAt||sold.isDeleted||sold.deletedAt)throw new PostSaleError('売却した商品の状態を確認できません。');
 const soldChannel:EcChannel|null=c.channel==='MERCARI'?'MERCARI_SHOPS':c.channel==='BASE'?'BASE':c.channel==='YAHOO'?'YAHOO':fromMarket(String(sold.market??''));
 const inventoryChannel=fromMarket(String(sold.market??''));
 if((c.channel!=='DIRECT'&&!soldChannel)||(!c.result.quantityDeferred&&inventoryChannel&&inventoryChannel!==soldChannel))
  throw new PostSaleError('注文と売却元の販路を確認できないため、出品操作を停止しました。');
 if(c.recordedEc){
  const match=recordedPair(c,sold,source,await listCategories());
  if(c.completedBy!==recordedActor||!match||match.soldId!==c.result.soldId||match.sourceId!==c.result.sourceId||
   match.remainingQuantity!==c.result.remainingQuantity||match.soldQuantity!==c.result.soldQuantity||
   source.updatedAt!==c.result.updatedAt||sold.updatedAt!==c.recordedEc.soldVersion)throw new PostSaleError('登録済みの売却と現在の在庫を再確認してください。');
  return {c,source,soldChannel,soldPack:1};
 }
 if(c.result.quantityDeferred){
  let marker;try{marker=(typeof source.customFields==='string'?JSON.parse(source.customFields):source.customFields)?.__belloYahooPayment;}catch{}
  if(c.channel!=='YAHOO'||c.yahooPaymentState!=='WAITING'||c.result.soldId!==source.id||source.quantity!==c.result.sourceQuantity||source.quantity!==c.result.remainingQuantity+c.result.soldQuantity||marker?.state!=='WAITING'||!marker.quantityDeferred||marker.candidateId!==c.id||marker.auctionId!==c.orderId||marker.request?.quantity!==c.result.soldQuantity)throw new PostSaleError('入金待ちの商品と数量の対応が変更されています。最新の在庫を確認してください。');
  const pack=marker.request?.pricing?.itemsPerUnit;
  return {c,source,soldChannel,soldPack:Number.isSafeInteger(pack)&&pack>0&&pack<=10000?pack:1};
 }
 let sale:Record<string,unknown>|undefined;
 try{const value=typeof sold.customFields==='string'?JSON.parse(sold.customFields):sold.customFields;sale=value?.__belloSale;}catch{}
 if(c.result.withoutEconveniListing===true&&(c.channel!=='DIRECT'||sale?.withoutEconveniListing!==true||sale.sourceInventoryId!==c.result.sourceId||sale.physicalQuantity!==c.result.soldQuantity||!(UNLISTED_SALE_MARKETS as readonly string[]).includes(String(sold.market??''))))throw new PostSaleError('eコンビニに出品しない売却記録を確認できません。');
 const expectedSource=c.result.sourceId===c.result.soldId?c.result.soldQuantity:c.result.remainingQuantity;
 const changed=!!replacement||source.updatedAt!==c.result.updatedAt||sold.updatedAt!==c.result.updatedAt;
 const exactYahooSale = !!auctionId && sold.market === 'ヤフオク' && sold.externalProductId === auctionId;
 if (replacement && (!exactYahooSale || typeof sold.saleEndDate !== 'string' ||
  sold.saleEndDate.slice(0, 10) !== c.saleDate ||
  (sale?.sourceInventoryId != null && sale.sourceInventoryId !== c.result.sourceId) ||
  (sale?.physicalQuantity != null && sale.physicalQuantity !== c.result.soldQuantity))) {
  throw new PostSaleError('出品IDに一致した売却記録の販売日または在庫との対応を確認してください。');
 }
 const identityMatches=(!!replacement && exactYahooSale)||sale?.sourceInventoryId===c.result.sourceId&&sale?.physicalQuantity===c.result.soldQuantity&&
  (c.channel==='DIRECT'||!!c.orderId&&sold.externalProductId===c.orderId);
 const categoryIds=inventoryCategoryIds(sold);
 const masters=changed?await listCategories():[];
 const hasSellingCategory=masters.some(m=>categoryIds.includes(m.id)&&['販売中','出品中'].includes(m.name));
 // A note/price/category edit must not permanently strand a completed sale. Rebuild the review
 // against the latest version, but only while the original sale identity and both quantities agree.
 const rawSoldQuantity: unknown = sold.quantity;
 const soldQuantity = rawSoldQuantity == null || rawSoldQuantity === '' ? 1 : rawSoldQuantity;
 const sourceQuantity = source.id === sold.id ? soldQuantity : source.quantity;
 if(sourceQuantity!==expectedSource||soldQuantity!==c.result.soldQuantity||changed&&!identityMatches)throw new PostSaleError('売却後に数量または注文の対応が変更されています。最新の在庫と注文をEC出品画面で確認してください。');
 if(changed){
  if(hasSellingCategory)throw new PostSaleError('売却した在庫が販売中に戻っています。売却の取り消しや再販売ではないか確認してください。');
 }
 let soldPack=1;const count=sale?.itemsPerUnit;if(typeof count==='number'&&Number.isSafeInteger(count)&&count>0&&count<=10000)soldPack=count;
 return {c,source,soldChannel,soldPack};
}
const key=(id:string)=>({pk:'SALE_EC#'+id});
async function yahooStopped(id:string){
 const actual=await readYahooPublicSaleEvidence(id,{checkCancellation:true}).catch(()=>null);
 if(!actual||actual.auctionId!==id||actual.status==='open')return undefined;
 return actual.highestBidders===0&&actual.bidders===0&&actual.bids===0;
}
// Only observe the original targets. Never give a held cancellation a second send opportunity.
export async function verifyRecordedStops(ports:PostSalePorts,candidateId:string,actor:string):Promise<PostSalePlan>{
 const plan=(await db.send(new GetCommand({TableName:table,Key:key(candidateId),ConsistentRead:true}))).Item as PostSalePlan|undefined;
 if(!plan||plan.candidateId!==candidateId||plan.actor!==actor||plan.id!==candidateId)throw new PostSaleError('停止受付を確認できません。');
 if(plan.state==='COMPLETE')return plan;
 if(plan.state!=='ATTENTION'||!plan.rows.length||plan.rows.some(r=>r.operation!=='STOP'||!['BLOCKED','DONE'].includes(r.state)||!['YAHOO','BASE'].includes(r.channel)&&!(r.channel==='MERCARI_SHOPS'&&r.state==='DONE'&&!!r.externalId)))return plan;
 const {c,source,soldChannel}=await context(candidateId);
 const automatic=c.state==='DONE'&&actor==='BELLO_SALE_AUTOMATION'&&c.completedBy===actor&&c.result?.remainingQuantity===0&&plan.remaining===0&&plan.availableQuantity===0&&c.result.updatedAt===source.updatedAt&&
  !!soldChannel&&!!c.externalListingId&&plan.listingIds?.[soldChannel]===c.externalListingId&&channels.every(ch=>ch===soldChannel||!plan.listingIds?.[ch]||plan.rows.some(r=>r.channel===ch));
 if((!c.recordedEc&&!automatic)||source.id!==plan.sourceId||source.updatedAt!==plan.sourceVersion||soldChannel!==plan.soldChannel)return plan;
 const stock=await ports.readStock?.(source,c.result!.remainingQuantity);
 if(!stock||stock.quantity!==0||stock.fingerprint!==plan.stockSnapshot?.fingerprint)return plan;
 const catalog=await ports.catalog(source.id);
 if(catalog.errors.length||channels.some(ch=>(catalog.channels[ch]?.[source.id]?.externalId??null)!==(plan.listingIds?.[ch]??null)))return plan;
 for(const r of plan.rows){
  // A verified Shops removal can clear its listing ID. Keep the receipt; never resend it.
  if(r.channel==='MERCARI_SHOPS'){
   if(soldChannel===r.channel||r.state!=='DONE'||!r.externalId||plan.listingIds?.[r.channel]&&r.externalId!==plan.listingIds[r.channel])return plan;
   continue;
  }
  if(!r.externalId||r.channel===soldChannel||r.externalId!==plan.listingIds?.[r.channel])return plan;
  if(r.channel==='BASE'){
   const checked=await readBackBaseStop(r);if(checked.state!=='DONE')return plan;
  }else if(!await yahooStopped(r.externalId))return plan;
 }
 const done:PostSalePlan={...plan,state:'COMPLETE',rows:plan.rows.map(r=>({...r,state:'DONE',message:'販売先で停止済みを確認しました。再送はしていません。'}))};
 await db.send(new PutCommand({TableName:table,Item:{...key(candidateId),...done,updatedAt:new Date().toISOString()},ConditionExpression:'#s=:s AND #t=:t',ExpressionAttributeNames:{'#s':'state','#t':'token'},ExpressionAttributeValues:{':s':'ATTENTION',':t':plan.token}}));
 return done;
}
export async function reviewPostSaleCore(ports:PostSalePorts,candidateId:string,actor:string,packSizes:Partial<Record<EcChannel,number>>={},assessment?:import('./tradeAssessment').Assessment,receiptOnly=false,baseReadback=false):Promise<PostSalePlan>{
 const old=(await db.send(new GetCommand({TableName:table,Key:key(candidateId),ConsistentRead:true}))).Item as (PostSalePlan&{pk:string})|undefined;
 // A detail read must never replace an empty completed receipt with a new review.
 if(old?.state==='COMPLETE'&&old.rows.length===0){
  const current=await context(candidateId);
  if(old.withoutEconveniListing)await verifyUnlistedSale(current.source.id);
  const catalog=old.withoutEconveniListing?null:await ports.catalog(current.source.id);
  const ids=Object.fromEntries(channels.map(channel=>[channel,catalog?.channels[channel]?.[current.source.id]?.externalId??null]));
  const sameIds=old.listingIds?channels.every(channel=>(old.listingIds?.[channel]??null)===ids[channel]):channels.every(channel=>channel===current.soldChannel||!ids[channel]);
  if(catalog?.errors.length||old.candidateId!==candidateId||old.sourceId!==current.source.id||old.sourceVersion!==current.source.updatedAt||old.remaining!==current.c.result!.remainingQuantity||old.soldChannel!==current.soldChannel||!sameIds)throw new PostSaleError('完了後の商品・数量・出品先を再確認してください。保存済みの完了記録は変更していません。');
  return old;
 }

 if(old&&(old.state==='QUEUED'||old.state==='EXECUTING'&&!!old.queuedAt||old.state==='COMPLETE'&&old.rows.length>0||old.state==='EXECUTING'&&old.expiresAt>Date.now())){
  if(old.state==='COMPLETE'&&!old.quantityDeferred)await ports.releaseStock?.(old.sourceId,candidateId);
  // An already completed EC confirmation must not keep showing 'stock unchanged'
  // after the payment worker has settled the inventory. Never resend EC actions.
  if(old.quantityDeferred){const c=await candidateStore().get(candidateId);if(c?.yahooPaymentState==='APPLIED'&&c.result&&!c.result.quantityDeferred){if(old.state==='COMPLETE')await ports.releaseStock?.(old.sourceId,candidateId);return {...old,quantityDeferred:false};}}
  return old;
 }
 const {c,source,soldChannel}=await context(candidateId);
 // A single unresolved automatic Yahoo stop can be checked independently of
 // the all-channel preview. The adapter rechecks the exact original binding and
 // reads the owned listing; it is forbidden to send a cancellation here.
 const onlyYahoo=old?.rows.length===1?old.rows[0]:undefined;
 if(old&&['ATTENTION','REVIEW'].includes(old.state)&&onlyYahoo?.channel==='YAHOO'&&onlyYahoo.operation==='STOP'&&onlyYahoo.automaticYahooNoFee&&(onlyYahoo.state==='VERIFY_REQUIRED'||onlyYahoo.dispatchState==='MAY_HAVE_SENT')&&onlyYahoo.state!=='DONE'&&ports.automaticYahooStop){
  if(old.candidateId!==candidateId||old.sourceId!==source.id||old.sourceVersion!==source.updatedAt||old.soldChannel!==soldChannel||!old.productId||soldChannel==='YAHOO'||c.result!.remainingQuantity!==0||old.remaining!==0||(old.availableQuantity??old.remaining)!==0)throw new PostSaleError('前回のヤフオク停止受付と商品・紐付けの版が一致しません。再送せず確認してください。');
  let result:Awaited<ReturnType<NonNullable<PostSalePorts['automaticYahooStop']>>>;
  try{result=await ports.automaticYahooStop({candidateId,inventoryId:old.sourceId,inventoryVersion:old.sourceVersion,externalId:onlyYahoo.externalId,expectedProductId:old.productId,reconcileOnly:true});}catch{result={status:'VERIFY_REQUIRED',message:yahooFeeHold};}
  const next:PostSalePlan={...old,rows:[{...onlyYahoo,state:result.status==='DONE'?'DONE':'VERIFY_REQUIRED',message:result.message}],state:'ATTENTION',updatedAt:new Date().toISOString()};
  await db.send(new PutCommand({TableName:table,Item:{...next,pk:key(candidateId).pk},ConditionExpression:'#state=:state AND #token=:token AND updatedAt=:updatedAt',ExpressionAttributeNames:{'#state':'state','#token':'token'},ExpressionAttributeValues:{':state':old.state,':token':old.token,':updatedAt':old.updatedAt}}));
  return next;
 }
 if(c.result!.withoutEconveniListing===true){
  if(old?.rows.length||old?.queuedAt)throw new PostSaleError('受付済みのEC処理があります。処理結果を確認してください。');
  await verifyUnlistedSale(source.id);
  const plan:PostSalePlan={id:candidateId,candidateId,sourceId:source.id,sourceVersion:source.updatedAt,soldChannel:null,remaining:c.result!.remainingQuantity,actor,expiresAt:Date.now()+600000,rows:[],state:'COMPLETE',token:randomUUID(),updatedAt:new Date().toISOString(),withoutEconveniListing:true};
  await db.send(new PutCommand({TableName:table,Item:{pk:key(candidateId).pk,...plan},ConditionExpression:old?'#state=:state AND #token=:token':'attribute_not_exists(pk)',...(old?{ExpressionAttributeNames:{'#state':'state','#token':'token'},ExpressionAttributeValues:{':state':old.state,':token':old.token}}:{})}));
  await ports.releaseStock?.(source.id,candidateId);
  return plan;
 }
 const stock=await ports.readStock?.(source,c.result!.remainingQuantity,undefined,ports.automatic&&(receiptOnly||old?.state==='ATTENTION')?old?.stockSnapshot:undefined,receiptOnly?c.result!.soldId:undefined);
 const available=stock?.quantity??c.result!.remainingQuantity;
 if(baseReadback){
  // Only reconcile the original stop receipt. Never rebuild or dispatch a new listing action here.
  const base=old?.rows.find(r=>r.channel==='BASE');
  if(!ports.automatic||!ports.automaticBaseStop||!old||old.state!=='REVIEW'||old.actor!==actor||old.queuedAt||old.quantityDeferred||
     old.candidateId!==candidateId||old.sourceId!==source.id||old.sourceVersion!==source.updatedAt||!old.productId||
     !soldChannel||soldChannel==='BASE'||old.soldChannel!==soldChannel||!stock||stock.quantity!==0||old.availableQuantity!==0||
     stock.fingerprint!==old.stockSnapshot?.fingerprint||!base?.externalId||base.state!=='VERIFY_REQUIRED'||base.operation!=='STOP'||
     old.rows.some(r=>r!==base&&r.state!=='DONE'))throw new PostSaleError('BASE停止の照合条件が変わりました。');
  const result=await ports.automaticBaseStop({candidateId,inventoryId:source.id,inventoryVersion:source.updatedAt,productId:old.productId,externalId:base.externalId,reconcileOnly:true});
  if(result.status!=='DONE')return old;
  const plan:PostSalePlan={...old,rows:old.rows.map(r=>r===base?{...r,state:'DONE',message:result.message}:r),token:randomUUID(),expiresAt:Date.now()+600000,updatedAt:new Date().toISOString()};
  await db.send(new PutCommand({TableName:table,Item:plan,ConditionExpression:'#state=:s AND #token=:t AND updatedAt=:u',ExpressionAttributeNames:{'#state':'state','#token':'token'},ExpressionAttributeValues:{':s':old.state,':t':old.token,':u':old.updatedAt}}));
  return plan;
 }
 if(receiptOnly){
  // A late desktop confirmation can close the existing stock step, never prepare a new external action.
  const r=old?.rows.find(x=>x.channel==='MERCARI_SHOPS');
  if(!ports.automatic||!old||old.actor!==actor||old.candidateId!==candidateId||old.state!=='REVIEW'||old.queuedAt||old.quantityDeferred||
     old.sourceId!==source.id||old.sourceVersion!==source.updatedAt||old.soldChannel!==soldChannel||old.remaining!==c.result!.remainingQuantity||
     !stock||!old.stockSnapshot||(old.stockSnapshot.fingerprint!==stock.fingerprint&&old.stockSnapshot.fingerprint!==stock.revalidatedFrom)||old.availableQuantity!==available||available<=0||
     !r||r.channel!=='MERCARI_SHOPS'||r.operation!=='STOCK'||!['READY','DONE'].includes(r.state)||r.targetQuantity!==available||
     old.rows.some(x=>x!==r&&x.state!=='DONE')||old.listingIds?.MERCARI_SHOPS!==r.externalId||
     !await ports.desktopMercariComplete?.({candidateId,inventoryId:source.id,inventoryVersion:source.updatedAt,externalId:r.externalId,title:String(source.name),targetQuantity:available,stockSnapshot:stock},true))
    throw new PostSaleError('PCの数量確認と在庫版が一致しません。');
  const catalog=await ports.catalog(source.id);
  if(catalog.errors.length||channels.some(ch=>(catalog.channels[ch]?.[source.id]?.externalId??null)!==(old.listingIds?.[ch]??null)))throw new PostSaleError('出品先が変更されています。');
  const plan:PostSalePlan={...old,stockSnapshot:stock,rows:old.rows.map(x=>x===r?{...r,state:'DONE',message:'PCで変更後の数量を再取得し、販売可能数との一致を確認しました。'}:x),token:randomUUID(),expiresAt:Date.now()+600000,updatedAt:new Date().toISOString()};
  delete plan.nextAt;
  await db.send(new PutCommand({TableName:table,Item:{...plan,pk:key(candidateId).pk},ConditionExpression:'#state=:s AND #token=:t AND updatedAt=:u',ExpressionAttributeNames:{'#state':'state','#token':'token'},ExpressionAttributeValues:{':s':old.state,':t':old.token,':u':old.updatedAt}}));
  return plan;
 }
 let correction:string|undefined;
 if(ports.automatic&&old&&old.rows.some(r=>r.operation==='STOCK'&&r.targetQuantity!==Math.floor(available/(r.unitsPerListing??1))&&r.channel!=='YAHOO')){
  const base=old.rows.find(r=>r.channel==='BASE'),shop=old.rows.find(r=>r.channel==='MERCARI_SHOPS');
  if(!assessment||!base?.adjustment||!shop||old.actor!==actor||old.candidateId!==candidateId||old.sourceId!==source.id||
     old.sourceVersion!==source.updatedAt||soldChannel!=='YAHOO'||old.soldChannel!==soldChannel||available<=0||
     old.rows.length!==2||base.operation!=='STOCK'||base.state!=='DONE'||shop.operation!=='STOCK'||shop.state!=='BLOCKED'||
     base.targetQuantity!==shop.targetQuantity||!base.targetQuantity||base.targetQuantity>=available||old.previousStockRows||base.targetQuantity!==c.result!.remainingQuantity||
     base.beforeQuantity!==available+c.result!.soldQuantity||old.availableQuantity!==available||(!old.stockSnapshot||old.stockSnapshot.fingerprint!==stock?.fingerprint&&old.stockSnapshot.fingerprint!==stock?.revalidatedFrom)||
     base.adjustment.listingId!==base.externalId||base.adjustment.productId!==old.productId||base.unitsPerListing!==1||
     assessment.channels?.BASE?.listing!==base.externalId||assessment.channels.BASE.pack!==1||
     assessment.channels.MERCARI_SHOPS?.listing!==shop.externalId||assessment.channels.MERCARI_SHOPS.pack!==1||
     base.adjustment.candidateId!==candidateId||base.adjustment.quantity!==base.targetQuantity||!stock)
   throw new PostSaleError('旧数量の反映状況を確認してください。変更は再送しません。');
  const desktop=createHash('sha256').update(JSON.stringify(['BELLO_DESKTOP_V1','STOCK',candidateId,shop.externalId])).digest('hex');
  const [receipt,parent,pc]=await Promise.all(['ECONVENI#SALE_ADJUST#'+source.id+'#'+candidateId+'#BASE','ECONVENI#SHOP_STOCK#'+source.id+'#'+candidateId,'SALE_DESKTOP#'+desktop].map(async pk=>(await db.send(new GetCommand({TableName:table,Key:{pk},ConsistentRead:true}))).Item));
  if(parent||pc||receipt?.pending||receipt?.done?.join(',')!=='EDIT,STOCK'||receipt?.request?.fingerprint!==base.adjustment.fingerprint)
    throw new PostSaleError('数量変更の送信履歴が不明です。再送しません。');
  correction=createHash('sha256').update(JSON.stringify(['quantity-correction',candidateId,stock.fingerprint,base.adjustment.fingerprint])).digest('hex');
 }
 const started=new Set(await Promise.all((old?.rows??[]).filter(r=>r.adjustment).map(async r=>await saleAdjustmentStarted(r.adjustment!)?r.channel:null)));
 const resuming=!correction&&old?.rows.some(r=>started.has(r.channel)&&r.state!=='DONE');
 const priorYahoo=old?.rows.find(r=>r.channel==='YAHOO'&&r.operation==='STOP'&&r.automaticYahooNoFee&&(r.state==='VERIFY_REQUIRED'||r.dispatchState==='MAY_HAVE_SENT'));
 const observed=await (resuming?Promise.resolve<Awaited<ReturnType<typeof reviewSaleBinding>>>({remote:null,reviews:{}}):reviewSaleBinding(source.id,actor,available===0?channels.filter(channel=>channel!==soldChannel&&!(ports.automatic&&ports.automaticBaseStop&&channel==='BASE')&&!((ports.automatic||priorYahoo)&&channel==='YAHOO')):[])).catch((e:unknown)=>{
  const code=String((e as {code?:string;name?:string})?.code||(e as Error)?.name||'Unknown');
  console.error('SALE_EC_REVIEW_FAILED',{phase:'binding',code:/^[A-Za-z_]{1,64}$/.test(code)?code:'Unknown'});
  throw new PostSaleError('売却登録と保存済みの紐付けは保持されています。eコンビニの最新状態を取得できませんでした。少し待って「結果を再確認」を押してください。');
 });
 const remote=observed.remote,catalog=await ports.catalog(source.id);
 if(ports.automatic&&!remote&&!resuming)throw new PostSaleError('eコンビニとの紐付け・最新状態が未確認です。');
 if(catalog.errors.length)throw new PostSaleError('販売先の紐付けを確認できません。再度確認してください。');
 if(c.recordedEc&&!stock)throw new PostSaleError('他の保管場所の在庫を確認してください。');
 if(c.recordedEc&&!resuming){
  if(!remote||!soldChannel||c.recordedEc.productId&&remote.productId!==c.recordedEc.productId||
     remote.channels[soldChannel].listingId!==c.recordedEc.listing)throw new PostSaleError('売却済みの注文と出品番号の対応を再確認してください。');
  for(const ch of channels)if(ch!==soldChannel&&remote.channels[ch].state==='ACTIVE'&&(!remote.channels[ch].listingId||remote.channels[ch].listingId!==catalog.channels[ch]?.[source.id]?.externalId))throw new PostSaleError('他販路の出品番号を確認できません。');
 }
 const rows:Row[]=[];
 for(const channel of channels){
  if(channel===soldChannel&&(c.recordedEc||available===0))continue;
  const prior=correction?undefined:old?.rows.find(r=>r.channel===channel);
  // Physical remainder is not necessarily the number of advertisements available.
  if(ports.automatic&&available>0&&assessment&&!prior&&(assessment.pieces>assessment.units||assessment.channels)){
   const listing=catalog.channels[channel]?.[source.id]?.externalId??remote?.channels[channel]?.listingId??(soldChannel===channel?c.externalListingId:undefined);
   const proof=assessment.channels?.[channel];
   if(listing&&!(channel===soldChannel&&channel==='YAHOO')){
    if(!proof||proof.listing!==listing||proof.pack>available||channel==='MERCARI_SHOPS'&&proof.pack!==1){
     rows.push({channel,externalId:listing,operation:'MANUAL',state:'BLOCKED',message:'販売単位または残数が未確認です。実個数をそのまま掲載しません。'});continue;
    }
    if(channel==='BASE')packSizes={...packSizes,BASE:proof.pack};
   }
  }
  if(prior?.state==='DONE'){rows.push(prior);continue;}
  if(channel==='YAHOO'&&prior?.operation==='STOP'&&(ports.automatic||prior.automaticYahooNoFee)&&(prior.state==='VERIFY_REQUIRED'||prior.dispatchState==='MAY_HAVE_SENT')){
   // Preserve the original target and version: a possibly sent stop may only be observed, never recreated as READY.
   const held={...prior,state:'VERIFY_REQUIRED' as const,message:yahooFeeHold};
   if(old?.candidateId!==candidateId||old.sourceId!==source.id||old.sourceVersion!==source.updatedAt||!old.productId||old.productId!==remote?.productId)throw new PostSaleError('前回のヤフオク停止受付と商品・紐付けの版が一致しません。再送せず確認してください。');
   if(prior.automaticYahooNoFee&&ports.automaticYahooStop){
    try{const result=await ports.automaticYahooStop({candidateId,inventoryId:old.sourceId,inventoryVersion:old.sourceVersion,externalId:prior.externalId,reconcileOnly:true});rows.push({...held,state:result.status==='DONE'?'DONE':'VERIFY_REQUIRED',message:result.message});}catch{rows.push(held);}
   }else rows.push(held);
   continue;
  }
  if(ports.automatic&&channel==='YAHOO'&&channel!==soldChannel&&available>0){
   const id=catalog.channels.YAHOO?.[source.id]?.externalId;
   if(!id)continue;
   // The auction adapter publishes one unit per auction. Do not cancel/relist a live auction to change its quantity.
   const actual=await readYahooPublicSaleEvidence(id).catch(()=>null);
   const ok=actual?.status==='open'&&actual.quantity===1;
   rows.push({channel,externalId:id,operation:'STOCK',state:ok?'DONE':'BLOCKED',beforeQuantity:actual?.quantity,targetQuantity:1,message:ok?'ヤフオクの出品数量1点を確認しました。':'オークションの出品数量を確認してください。'});
   continue;
  }
  if(ports.automatic&&channel==='MERCARI_SHOPS'){
   // Existing desktop requests keep their original route and receipt, including unknown results.
   if(prior){
    if(prior.mercariRemoval&&prior.state==='VERIFY_REQUIRED'){
     try{const result=await ports.automaticMercariRemoval?.({candidateId,inventoryId:source.id,inventoryVersion:source.updatedAt,externalId:prior.externalId,productId:prior.mercariRemovalProductId??'',reconcileOnly:true});rows.push({...prior,state:result?.status==='DONE'?'DONE':'VERIFY_REQUIRED',message:result?.message??prior.message});}catch{rows.push(prior);}
    }else rows.push(prior);
    continue;
   }
   if(available===0&&channel!==soldChannel&&futureMercariRemoval(c,ports.mercariRemovalEnabledAt)){
    const linked=catalog.channels[channel]?.[source.id],fresh=remote?.channels[channel];
    if(!linked?.externalId)continue;
    if(fresh?.listingId!==linked.externalId||!remote?.productId)throw new PostSaleError('メルカリShopsの出品IDと親商品を照合してください。');
    rows.push({channel,externalId:linked.externalId,operation:'STOP',state:ports.automaticMercariRemoval?'READY':'BLOCKED',mercariRemoval:true,mercariRemovalProductId:observed.productIds?.MERCARI_SHOPS??remote.productId,message:'eコンビニ経由でこのメルカリShops出品だけを削除して停止し、親商品を保持します。'});continue;
   }
   const linked=catalog.channels[channel]?.[source.id];
   const externalId=linked?.externalId||(soldChannel===channel?c.externalListingId:'');
   if(channel===soldChannel&&available===0)continue;
   if(!externalId)continue;
   if(remote?.channels[channel].listingId&&remote.channels[channel].listingId!==externalId||soldChannel===channel&&c.externalListingId&&c.externalListingId!==externalId)throw new PostSaleError('メルカリShopsの出品IDが変わっています。先に照合してください。');
   rows.push({channel,externalId,operation:available===0?'STOP':'STOCK',state:'READY',targetQuantity:available,message:'接続中のパソコンで商品名と写真を照合して数量を変更します。'});continue;
  }
  if(channel===soldChannel){
   if(channel==='YAHOO'&&available>0){
    if(c.result!.quantityDeferred||c.yahooPaymentState==='WAITING')rows.push({channel,externalId:c.externalListingId??'',operation:'MANUAL',state:'BLOCKED',message:'入金待ちです。売却元ページを保持し、再出品しません。'});
   }else if(channel==='MERCARI_SHOPS'&&available>0)rows.push({channel,externalId:c.externalListingId??'',operation:'MANUAL',state:'BLOCKED',targetQuantity:available,message:'売れたページを残し、メルカリShopsで残り数量を手動変更してください。',currentState:'売却先・ページ保持'});
   continue;
  }
  if(prior?.adjustment&&started.has(channel)){if(packSizes[channel]!==undefined&&packSizes[channel]!==prior.unitsPerListing)throw new PostSaleError('処理開始後は点数を変更できません。');rows.push({...prior,state:'READY'});continue;}
  const linked=catalog.channels[channel]?.[source.id];
  // Preserve unknown proof even while its binding is missing or replaced.
  if(ports.automatic&&ports.automaticBaseStop&&channel==='BASE'&&available===0&&soldChannel&&channel!==soldChannel){
   const listing=linked?.externalId??prior?.externalId;
   if(!listing)continue;
   if(prior&&prior.externalId!==listing)throw new PostSaleError('BASEの出品番号が変わりました。');
   const uncertain=prior?.dispatchState==='MAY_HAVE_SENT'||prior?.state==='VERIFY_REQUIRED';
   const productId=prior?.ecProductId??observed.productIds?.BASE??remote?.productId??old?.productId;
   if(uncertain){
    const result=await ports.automaticBaseStop({candidateId,inventoryId:source.id,inventoryVersion:source.updatedAt,productId:productId??'',externalId:listing,reconcileOnly:true});
    rows.push({channel,operation:'STOP',state:result.status==='DONE'?'DONE':'VERIFY_REQUIRED',externalId:listing,message:result.message});
   }else{
    const safe=!!productId&&remote?.channels.BASE.listingId===listing;
    rows.push({channel,operation:'STOP',externalId:listing,ecProductId:productId,state:safe?'READY':'BLOCKED',message:safe?'eコンビニでBASEの未売却ページだけを停止します。':'BASEの出品番号を照合できません。'});
   }
   continue;
  }
  if(channel==='BASE'&&prior?.operation==='STOP'&&['VERIFY_REQUIRED','BLOCKED'].includes(prior.state)){
   if(ports.automatic&&prior.dispatchState==='NOT_SENT'&&(prior.recoveryAttempts??0)<2&&linked?.externalId===prior.externalId&&available===0){
    const review=await ports.reviewStop(source.id,'BASE',actor);
    if(review.status==='READY'){rows.push({...prior,state:'READY',review,recoveryAttempts:(prior.recoveryAttempts??0)+1,message:'未送信の停止を、最新の在庫と同じ出品番号で再確認しました。'});continue;}
   }
   rows.push(linked?.externalId===prior.externalId?await readBackBaseStop(prior):{...prior,state:'VERIFY_REQUIRED',message:'BASEの紐付けが変わっています。前回の停止は再送せず確認してください。'});continue;
  }
  if(!linked?.externalId)continue;
  if(prior&&prior.externalId!==linked.externalId){rows.push({...prior,state:'BLOCKED',message:'出品番号が変更されています。EC出品画面で確認してください。'});continue;}
  const fresh=remote?.channels[channel];
  if(fresh?.listingId&&fresh.listingId!==linked.externalId)throw new PostSaleError('最新の出品IDと保存された紐付けが一致しません。');
  const prepared=observed.reviews[channel];
  if(fresh&&!fresh.listingId&&linked.externalId&&channel!=='BASE'&&prepared?.status!=='DONE'){
   rows.push({channel,externalId:linked.externalId,operation:available===0?'STOP':'MANUAL',state:'BLOCKED',currentState:'出品番号未確認',message:'eコンビニで出品番号が外れています。出品停止済みとは断定できないため、販売先で確認してください。別の商品への操作は行いません。'});continue;
  }
  if(c.recordedEc&&channel==='YAHOO'&&available===0&&!prior){
   const safe=await yahooStopped(linked.externalId);
   if(safe!==undefined){
    rows.push({channel,externalId:linked.externalId,operation:'STOP',state:safe?'DONE':'BLOCKED',message:safe?'終了済みのオークションを確認しました。':'終了したオークションの落札状況を確認してください。'});continue;
   }
  }
  if(!prepared&&channel!=='BASE'&&(fresh?fresh.state!=='ACTIVE':linked.state!=='ACTIVE')&&!prior){
   if(c.recordedEc)rows.push({channel,externalId:linked.externalId,operation:'STOP',state:'BLOCKED',message:'他販路での停止を確認できません。'});
   continue;
  }
  if(available===0){
   // eConveni cancellation has no server-side no-fee constraint. A sale grants no fee approval.
   if(ports.automatic&&channel==='YAHOO'){rows.push({channel,externalId:linked.externalId,operation:'STOP',state:ports.automaticYahooStop?'READY':'BLOCKED',automaticYahooNoFee:!!ports.automaticYahooStop,message:ports.automaticYahooStop?'所有者・入札・手数料なし取消の条件を確認してから停止します。':yahooFeeHold,currentState:'無料取消の確認待ち'});continue;}
   if(c.recordedEc&&channel==='BASE'){
    const read=await readBackBaseStop({channel,operation:'STOP',state:'BLOCKED',externalId:linked.externalId,message:''});
    if(read.state==='DONE'){rows.push(read);continue;}
   }
   const review=prepared??await ports.reviewStop(source.id,channel,actor);
   rows.push({channel,externalId:linked.externalId,operation:'STOP',state:review.status==='READY'?'READY':review.status==='DONE'?'DONE':'BLOCKED',message:review.message,review,currentState:review.status==='DONE'?'停止中':fresh?.state==='ACTIVE'?'出品中':'状態確認'});
  }else if(channel==='BASE'){
   if(ports.automatic&&/セット|一山|ペア|pair|bundle|(?<![a-z])set\b/i.test(observed.remote?.title??'')){
    rows.push({channel,externalId:linked.externalId,operation:'MANUAL',state:'BLOCKED',message:'セット構成を確認してから数量を変更してください。'});continue;
   }
   const remote=await readBaseItem(linked.externalId);
   if(correction&&(remote.quantity!==old?.rows.find(r=>r.channel==='BASE')?.targetQuantity||remote.hasVariations||!remote.visible))throw new PostSaleError('前回のBASE反映値を確認できません。');
   const pack=packSizes[channel]??prior?.unitsPerListing??1;
   if(!Number.isSafeInteger(pack)||pack<1||pack>10000)throw new PostSaleError('販売先の1商品あたりの点数を確認してください。');
    const target=Math.floor(available/pack);
   if(prior?.state==='VERIFY_REQUIRED'){
    rows.push({...prior,state:remote.quantity===prior.targetQuantity&&remote.title===(prior.targetTitle??stockCountTitle(remote.title,available))?'DONE':'VERIFY_REQUIRED',message:remote.quantity===prior.targetQuantity&&remote.title===(prior.targetTitle??stockCountTitle(remote.title,available))?'前回の数量更新を確認しました。':'前回の数量更新は未確認です。再送せずBASEで確認してください。'});continue;
   }
   const adjustment=remote.hasVariations?null:await reviewSaleAdjustment({candidateId:correction??candidateId,inventoryId:source.id,channel,listingId:linked.externalId,remaining:available,pack,inventoryVersion:source.updatedAt});
   rows.push({channel,externalId:linked.externalId,operation:'STOCK',state:remote.hasVariations?'BLOCKED':adjustment?'READY':remote.quantity===target&&stockCountTitle(remote.title,available)===remote.title?'DONE':'READY',message:remote.hasVariations?'バリエーション別の在庫はBASEで確認してください。':adjustment?'eコンビニの保存情報を揃えてからBASEの数量を変更します。':'BASEの在庫数量を変更します。',beforeQuantity:remote.quantity,beforeTitle:remote.title,targetTitle:stockCountTitle(remote.title,available),targetQuantity:target,unitsPerListing:pack,adjustment:adjustment??undefined,currentState:remote.visible?'出品中':'停止中'});
  }else rows.push({channel,externalId:linked.externalId,operation:'MANUAL',state:'BLOCKED',targetQuantity:available,message:channel==='MERCARI_SHOPS'?'メルカリShopsで残り数量を手動変更してください。出品の削除は行いません。':'出品中のヤフオクは、残り在庫に合わせて手動で確認してください。売却済みページの再出品とは別の操作です。',currentState:'出品中'});
 }
 const plan:PostSalePlan={...(correction?{previousStockRows:old?.rows}:old?.previousStockRows?{previousStockRows:old.previousStockRows}:{}),stockSnapshot:stock,availableQuantity:available,listingIds:Object.fromEntries(channels.map(channel=>[channel,catalog.channels[channel]?.[source.id]?.externalId??null])),id:candidateId,candidateId,sourceId:source.id,sourceVersion:source.updatedAt,soldChannel,remaining:c.result!.remainingQuantity,quantityDeferred:c.result!.quantityDeferred===true,actor,expiresAt:Date.now()+600000,rows,state:'REVIEW',token:randomUUID(),updatedAt:new Date().toISOString(),title:String(source.name),productId:remote?.productId??old?.productId,checkedAt:new Date().toISOString()};
 await db.send(new PutCommand({TableName:table,Item:{pk:key(candidateId).pk,...plan},ConditionExpression:old?'#state=:state AND #token=:token':'attribute_not_exists(pk)',...(old?{ExpressionAttributeNames:{'#state':'state','#token':'token'},ExpressionAttributeValues:{':state':old.state,':token':old.token}}:{})}));return plan;
}
/** A separate explicit approval starts a new STOP attempt only after exact live revalidation.
 * Ordinary refreshes and automatic workers retain the existing read-only receipt. */
export async function recoverBaseStopCore(ports:PostSalePorts,candidateId:string,actor:string,token:string,externalId:string):Promise<PostSalePlan>{
 const old=(await db.send(new GetCommand({TableName:table,Key:key(candidateId),ConsistentRead:true}))).Item as PostSalePlan|undefined;
 const prior=old?.rows.find(r=>r.channel==='BASE');
 if(!old||old.token!==token||!['ATTENTION','REVIEW'].includes(old.state)||!prior||prior.operation!=='STOP'||!['BLOCKED','VERIFY_REQUIRED'].includes(prior.state)||prior.externalId!==externalId)throw new PostSaleError('前回の停止受付を確認してください。');
 const current=await context(candidateId),stock=await ports.readStock?.(current.source,current.c.result!.remainingQuantity);
 if(current.soldChannel==='BASE'||(stock?.quantity??current.c.result!.remainingQuantity)!==0)throw new PostSaleError('販売可能な在庫が残っています。停止対象を確認してください。');
 const catalog=await ports.catalog(current.source.id);
 if(catalog.errors.length||catalog.channels.BASE?.[current.source.id]?.externalId!==externalId)throw new PostSaleError('BASEの出品番号が変わっています。前回の対象と紐付けを確認してください。');
 const observed=await readBaseItem(externalId);
 if(observed.id!==externalId)throw new PostSaleError('BASEの出品番号を照合できません。');
 const review=observed.visible?await ports.reviewStop(current.source.id,'BASE',actor):undefined;
 if(observed.visible&&review?.status!=='READY')throw new PostSaleError(review?.message??'停止の再確認を準備できません。');
 const row:Row={channel:'BASE',externalId,operation:'STOP',state:observed.visible?'READY':'DONE',review,message:observed.visible?'公開中の同じBASE出品を再確認しました。新しい停止確認として受け付けます。':'BASEの停止を確認しました。'};
 const next:PostSalePlan={...old,stockSnapshot:stock,availableQuantity:0,sourceVersion:current.source.updatedAt,actor,token:randomUUID(),expiresAt:Date.now()+600000,state:'REVIEW',updatedAt:new Date().toISOString(),queuedAt:undefined,nextAt:undefined,executionLeaseUntil:undefined,rows:old.rows.map(r=>r===prior?row:r),baseStopHistory:[...(old.baseStopHistory??[]),{row:prior,token:old.token,at:old.updatedAt}]};
 await db.send(new PutCommand({TableName:table,Item:{pk:key(candidateId).pk,...next},ConditionExpression:'#t=:token AND #s=:state',ExpressionAttributeNames:{'#t':'token','#s':'state'},ExpressionAttributeValues:{':token':old.token,':state':old.state}}));return next;
}
export async function executePostSaleCore(ports:PostSalePorts,candidateId:string,actor:string,token:string,confirmed:boolean,terms=false):Promise<PostSalePlan>{
 const p=(await db.send(new GetCommand({TableName:table,Key:key(candidateId),ConsistentRead:true}))).Item as PostSalePlan|undefined;
 if(!confirmed||!p||p.actor!==actor||p.token!==token)throw new PostSaleError('変更内容を確認してください。');
 const resume=!!ports.background&&p.state==='EXECUTING'&&!!p.queuedAt&&(p.executionLeaseUntil??p.expiresAt)<Date.now();
 if(p.state!=='REVIEW'&&!(ports.background&&p.state==='QUEUED')&&!resume){if(p.state==='COMPLETE'&&!p.quantityDeferred)await ports.releaseStock?.(p.sourceId,candidateId);return p;}
 if(!ports.background&&p.queuedAt)throw new PostSaleError('受付済みです。バックグラウンドで処理しています。');
 const current=await context(candidateId);
 const available=p.availableQuantity??p.remaining;
 const previousSourceVersion=p.sourceVersion;
 const paymentRebase=p.quantityDeferred&&p.sourceVersion!==current.source.updatedAt&&await settledYahooContinuation(candidateId,p.sourceId,p.sourceVersion,p.remaining);
 if(p.stockSnapshot){const stock=await ports.readStock?.(current.source,current.c.result!.remainingQuantity,current.c.recordedEc?undefined:p.stockSnapshot);if(!stock||stock.fingerprint!==p.stockSnapshot.fingerprint)throw new PostSaleError('別の保管場所を含む販売可能数が変更されています。再確認してください。');p.stockSnapshot=stock;}
 if(paymentRebase){p.sourceVersion=current.source.updatedAt;p.quantityDeferred=false;}
 if(p.expiresAt<Date.now()||p.sourceVersion!==current.source.updatedAt||p.soldChannel!==current.soldChannel||p.rows.some(r=>r.channel===current.soldChannel&&r.operation!=='MANUAL'&&!(r.channel==='MERCARI_SHOPS'&&r.operation==='STOCK'&&r.targetQuantity===available&&available>0)))throw new PostSaleError('確認期限または対象の商品が変わりました。');
 if(ports.automatic&&p.rows.some(r=>r.channel===p.soldChannel&&!(available>0&&(r.channel==='MERCARI_SHOPS'&&r.operation==='STOCK'))&&!((p.quantityDeferred||current.c.yahooPaymentState==='WAITING')&&r.operation==='MANUAL')))throw new PostSaleError('販売先への操作を確認してください。');
 if(p.rows.some(r=>r.state==='READY'&&r.requiresTerms)&&!terms)throw new PostSaleError('Yahoo!オークションのガイドラインを確認してください。');
 let completedDesktopRow:Row|undefined;
 if(p.nextAt&&p.nextAt>Date.now()){
  const first=p.rows.find(row=>row.state!=='DONE');
  if(first?.state==='READY'&&first.channel==='MERCARI_SHOPS'&&['STOCK','STOP'].includes(first.operation)&&first.targetQuantity!==undefined&&ports.desktopMercariComplete&&await ports.desktopMercariComplete({candidateId,inventoryId:p.sourceId,inventoryVersion:p.sourceVersion,externalId:first.externalId,title:String(current.source.name),targetQuantity:first.targetQuantity,stockSnapshot:p.stockSnapshot}))completedDesktopRow=first;
  else return p;
 }
 // A new direct sale fences this plan in its inventory commit. Conversely, an
 // old EC execution may acquire its lease only while the same stock version
 // still exists. The two transactions cannot both win with stale quantities.
 await db.send(new TransactWriteCommand({TransactItems:[
  ...(p.stockSnapshot?.guards??p.stockSnapshot?.members??[]).filter(m=>m.id!==p.sourceId).map(m=>({ConditionCheck:{TableName:inventoryTable('Inventory'),Key:{id:m.id},ConditionExpression:'updatedAt=:v',ExpressionAttributeValues:{':v':m.version}}})),
  {ConditionCheck:{TableName:inventoryTable('Inventory'),Key:{id:p.sourceId},ConditionExpression:'updatedAt=:v AND (attribute_not_exists(isDeleted) OR isDeleted=:no OR isDeleted=:empty) AND (attribute_not_exists(deletedAt) OR deletedAt=:empty)',ExpressionAttributeValues:{':v':p.sourceVersion,':no':false,':empty':null}}},
  {Update:{TableName:table,Key:key(candidateId),UpdateExpression:'SET #s=:busy,executionLeaseUntil=:lease'+(paymentRebase?',sourceVersion=:sourceVersion,quantityDeferred=:deferred'+(p.stockSnapshot?',stockSnapshot=:stockSnapshot':''):''),ConditionExpression:'#s=:review AND #t=:token'+(resume?' AND executionLeaseUntil<:now':'')+(paymentRebase?' AND sourceVersion=:previousVersion':''),ExpressionAttributeNames:{'#s':'state','#t':'token'},ExpressionAttributeValues:{':busy':'EXECUTING',':review':p.state,':token':token,':lease':Date.now()+210000,...(resume?{':now':Date.now()}:{}),...(paymentRebase?{':sourceVersion':p.sourceVersion,':previousVersion':previousSourceVersion,':deferred':false,...(p.stockSnapshot?{':stockSnapshot':p.stockSnapshot}:{})}:{})}}},
 ]}));
 p.state='EXECUTING';
 p.executionLeaseUntil=Date.now()+210000;
 p.nextAt=undefined;
 if(completedDesktopRow){completedDesktopRow.state='DONE';completedDesktopRow.message='保存済みのPC照合・数量確認記録を確認しました。';await persist(p);}
 if(resume){
  // An interrupted external call is observed first. Durable child receipts prevent replay.
  for(const row of p.rows.filter(r=>r.state==='VERIFY_REQUIRED')){
   if(row.mercariRemoval)continue; // Dedicated read-only reconciliation below.
   if(row.channel==='BASE'&&row.operation==='STOP')continue; // Reconciled below through the official read API only.
   if((ports.automatic||row.automaticYahooNoFee)&&row.channel==='YAHOO'&&row.operation==='STOP'){row.message=yahooFeeHold;}
   else if(row.adjustment)row.state='READY';
   else if(row.operation==='STOP'&&row.review){const r=await ports.executeStop(row.review,actor);row.message=r.message;if(r.status==='DONE')row.state='DONE';}
   else if(row.channel==='BASE'){const r=await readBaseItem(row.externalId);if(r.quantity===row.targetQuantity&&r.title===row.targetTitle){row.state='DONE';row.message='前回の数量更新を確認しました。';}}
  }
  await persist(p);
 }
 for(const row of p.rows){
  if(row.mercariRemoval&&row.state==='VERIFY_REQUIRED'){
   try{const result=await ports.automaticMercariRemoval?.({candidateId,inventoryId:p.sourceId,inventoryVersion:p.sourceVersion,externalId:row.externalId,productId:row.mercariRemovalProductId??'',reconcileOnly:true});row.state=result?.status==='DONE'?'DONE':'VERIFY_REQUIRED';row.message=result?.message??'前回の削除結果を再送せず確認してください。';}catch{row.message='前回の削除結果は未確認です。再送せず確認してください。';}
   await persist(p);continue;
  }
  if(row.channel==='BASE'&&row.operation==='STOP'&&row.state==='VERIFY_REQUIRED'){
   try{
    const catalog=await ports.catalog(p.sourceId);
    if(catalog.errors.length||catalog.channels.BASE?.[p.sourceId]?.externalId!==row.externalId)throw Error('BASE_BINDING_CHANGED');
    Object.assign(row,await readBackBaseStop(row));
   }catch{row.message='BASEの停止結果を確認できません。再送せず、同じ受付で確認してください。';}
   await persist(p);continue;
  }
  if(row.channel==='YAHOO'&&row.operation==='STOP'&&row.automaticYahooNoFee&&row.state!=='DONE'&&(row.state==='VERIFY_REQUIRED'||row.dispatchState==='MAY_HAVE_SENT')){
   row.state='VERIFY_REQUIRED';
   try{const result=await ports.automaticYahooStop?.({candidateId,inventoryId:p.sourceId,inventoryVersion:p.sourceVersion,externalId:row.externalId,reconcileOnly:true});row.state=result?.status==='DONE'?'DONE':'VERIFY_REQUIRED';row.message=result?.message??yahooFeeHold;}catch{row.message=yahooFeeHold;}
   await persist(p);continue;
  }
  if(row.state!=='READY')continue;
  // Protect older persisted plans too; never send a fee-unsafe automatic cancellation.
  if(ports.automatic&&row.channel==='YAHOO'&&row.operation==='STOP'&&!(row.automaticYahooNoFee&&ports.automaticYahooStop)){row.state='BLOCKED';row.message=yahooFeeHold;await persist(p);continue;}
  // Record an uncertain outcome before crossing the external boundary. Repeating the request cannot resend it.
  row.state='VERIFY_REQUIRED';row.dispatchState='NOT_SENT';row.message='変更結果を確認中です。';await persist(p);
  try{
   const latest=await context(candidateId);
   if(p.stockSnapshot){const stock=await ports.readStock?.(latest.source,latest.c.result!.remainingQuantity,latest.c.recordedEc?undefined:p.stockSnapshot);if(stock?.fingerprint!==p.stockSnapshot.fingerprint)throw new PostSaleError('保管場所別の在庫が変わりました。');}
   if(latest.source.updatedAt!==p.sourceVersion||latest.soldChannel!==p.soldChannel||row.channel===latest.soldChannel&&!(ports.automatic&&row.channel==='MERCARI_SHOPS'&&row.operation==='STOCK'&&row.targetQuantity===available&&available>0))throw new PostSaleError('在庫の状態が変わりました。');
   row.dispatchState='MAY_HAVE_SENT';await persist(p);
   if(ports.automatic&&ports.automaticBaseStop&&row.channel==='BASE'&&row.operation==='STOP'&&latest.soldChannel){
    if(available!==0||!row.ecProductId||row.externalId!==p.listingIds?.BASE)throw new PostSaleError('BASE停止対象が変わりました。');
    const result=await ports.automaticBaseStop({candidateId,inventoryId:p.sourceId,inventoryVersion:p.sourceVersion,externalId:row.externalId,productId:row.ecProductId});
    row.message=result.message;
    row.state=result.status==='DONE'?'DONE':result.status==='WAIT'?'READY':'VERIFY_REQUIRED';
    if(result.status==='WAIT'){row.dispatchState='NOT_SENT';p.nextAt=result.nextAt??Date.now()+30000;p.state='REVIEW';await persist(p);return p;}
   }else if(ports.automatic&&row.channel==='YAHOO'&&row.operation==='STOP'&&row.automaticYahooNoFee&&ports.automaticYahooStop){
    const result=await ports.automaticYahooStop({candidateId,inventoryId:p.sourceId,inventoryVersion:p.sourceVersion,externalId:row.externalId});
    row.state=result.status==='DONE'?'DONE':result.status==='WAIT'?'READY':result.status==='VERIFY_REQUIRED'?'VERIFY_REQUIRED':'BLOCKED';row.message=result.message;
    if(result.status==='WAIT'){p.nextAt=result.nextAt??Date.now()+30000;p.state='REVIEW';await persist(p);return p;}
   }else if(row.mercariRemoval){
    if(!ports.automatic||!futureMercariRemoval(latest.c,ports.mercariRemovalEnabledAt)||available!==0||!ports.automaticMercariRemoval)throw new PostSaleError('今後の売却に対する停止条件を確認してください。');
    const result=await ports.automaticMercariRemoval({candidateId,inventoryId:p.sourceId,inventoryVersion:p.sourceVersion,externalId:row.externalId,productId:row.mercariRemovalProductId??''});
    row.state=result.status==='DONE'?'DONE':result.status==='WAIT'?'READY':result.status==='VERIFY_REQUIRED'?'VERIFY_REQUIRED':'BLOCKED';row.message=result.message;
    if(result.status==='WAIT'){p.nextAt=result.nextAt??Date.now()+30000;p.state='REVIEW';await persist(p);return p;}
   }else if(ports.automatic&&row.channel==='MERCARI_SHOPS'){

    if(!ports.desktopMercari)throw new PostSaleError('パソコンへの依頼先が未設定です。');
    const result=await ports.desktopMercari({candidateId,inventoryId:p.sourceId,inventoryVersion:p.sourceVersion,externalId:row.externalId,title:String(latest.source.name),targetQuantity:row.targetQuantity??0,stockSnapshot:p.stockSnapshot});
    row.state=result.status==='DONE'?'DONE':result.status==='WAIT'?'READY':result.status==='VERIFY_REQUIRED'?'VERIFY_REQUIRED':'BLOCKED';row.message=result.message;
    if(result.status==='WAIT'){p.nextAt=result.nextAt??Date.now()+60_000;p.state='REVIEW';await persist(p);return p;}
   }else if(row.adjustment){
    const result=await executeSaleAdjustment(row.adjustment);
    row.state=result.status==='DONE'?'DONE':result.status==='WAIT'?'READY':'VERIFY_REQUIRED';row.message=result.message;
    if('newListingId'in result)row.newListingId=result.newListingId;
    if(result.status==='WAIT'){p.nextAt=result.nextAt??Date.now()+30000;p.state=ports.background?'QUEUED':'REVIEW';await persist(p);return p;}
   }else if(row.operation==='STOP'&&row.review){
    const result=await ports.executeStop(row.review,actor);
    row.state=result.status==='DONE'?'DONE':result.status==='WAIT'?'READY':row.channel==='BASE'?'VERIFY_REQUIRED':'BLOCKED';row.message=result.message;
    if(result.status==='WAIT'){p.nextAt=result.nextAt??Date.now()+30000;p.state=ports.background?'QUEUED':'REVIEW';await persist(p);return p;}
   }else if(row.channel==='BASE'&&row.targetQuantity!==undefined){
    const linked=await getChannelListing(p.sourceId,'BASE');if(linked?.externalListingId!==row.externalId)throw new PostSaleError('紐付けが変わりました。');
    const remote=await readBaseItem(row.externalId);if(remote.hasVariations||remote.quantity!==row.beforeQuantity||row.beforeTitle!==undefined&&remote.title!==row.beforeTitle)throw new PostSaleError('販売先の数量が変わりました。確認してください。');
    const lock=await claimBaseManual(linked);
    try{const title=stockCountTitle(remote.title,available);await setManualBaseStock(row.externalId,row.targetQuantity,title);const read=await readBaseItem(row.externalId);if(read.quantity!==row.targetQuantity||read.title!==title)throw new PostSaleError('数量更新を確認できません。');await finishBaseManual(linked,lock,{status:read.visible?'ACTIVE':'PAUSED'});row.state='DONE';row.message='在庫数量を確認しました。';}
    catch(e){await finishBaseManual(linked,lock,{status:'ERROR',lastError:'売却後の数量更新を確認してください。'}).catch(()=>{});throw e;}
   }
  }catch{row.message='変更結果を確認できません。重複送信せず販売先で確認してください。';}
  await persist(p);
 }
 p.state=p.rows.every(r=>r.state==='DONE')?'COMPLETE':'ATTENTION';await persist(p);if(p.state==='COMPLETE'&&!p.quantityDeferred)await ports.releaseStock?.(p.sourceId,candidateId);return p;
}
async function persist(p:PostSalePlan){await db.send(new PutCommand({TableName:table,Item:{pk:key(p.id).pk,...p,updatedAt:new Date().toISOString()},ConditionExpression:'#t=:t',ExpressionAttributeNames:{'#t':'token'},ExpressionAttributeValues:{':t':p.token}}));}

/** Exact official item read only. An active or unreadable item never authorizes another STOP. */
async function readBackBaseStop(row:Row):Promise<Row>{
 try{
  const observed=await readBaseItem(row.externalId);
  if(observed.id!==row.externalId)throw Error('BASE_LISTING_CHANGED');
  return observed.visible===false?{...row,state:'DONE',message:'BASEの出品停止を公式APIで確認しました。'}:{...row,state:'VERIFY_REQUIRED',message:'BASEは出品中です。前回の停止は再送せず、販売先で確認してください。'};
 }catch{return {...row,state:'VERIFY_REQUIRED',message:'BASEの停止結果を確認できません。再送せず、同じ受付で確認してください。'};}
}

export interface PostSalePorts {
 readStock?:(source:Record<string,unknown>,remaining:number,expected?:import('./saleStock').SaleStockSnapshot,prior?:import('./saleStock').SaleStockSnapshot,soldId?:string)=>Promise<import('./saleStock').SaleStockSnapshot>;
 automatic?:boolean;
 mercariRemovalEnabledAt?:string;
 automaticMercariRemoval?:(request:import('../listing/econveni/automaticMercariRemoval').MercariRemovalRequest)=>Promise<import('../listing/econveni/automaticMercariRemoval').MercariRemovalResult>;
 automaticBaseStop?:(request:import('../listing/econveni/automaticBaseStop').BaseStopRequest)=>Promise<EcReview>;
 automaticYahooStop?:(request:import('./automaticYahooStopCore').AutomaticYahooStopRequest)=>Promise<import('./automaticYahooStopCore').AutomaticYahooStopResult>;
 /** Private durable worker only. Browser calls enqueue the reviewed token instead. */
 background?:boolean;
 catalog:(id:string)=>Promise<EcCatalog>;
 reviewStop:(id:string,channel:EcChannel,actor:string)=>Promise<EcReview>;
 executeStop:(review:EcReview,actor:string)=>Promise<EcReview>;
 releaseStock?:(inventoryId:string,candidateId:string)=>Promise<void>;
 desktopMercari?:(request:{candidateId:string;inventoryId:string;inventoryVersion:string;externalId:string;title:string;targetQuantity:number;stockSnapshot?:import('./saleStock').SaleStockSnapshot})=>Promise<{status:'DONE'|'WAIT'|'REVIEW'|'VERIFY_REQUIRED';nextAt?:number;message:string}>;
 desktopMercariComplete?:(request:{candidateId:string;inventoryId:string;inventoryVersion:string;externalId:string;title:string;targetQuantity:number;stockSnapshot?:import('./saleStock').SaleStockSnapshot},lateReceipt?:boolean)=>Promise<boolean>;
}
