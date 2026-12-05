import type {MarkdownObservation} from './markdown';
import {randomUUID} from 'node:crypto';
import {markdownFingerprint,type MarkdownExecution} from './markdownBase';
import {observedProductContentFingerprint,type ObservedProductRead} from './mercariBridge/webHttpObservedProductContract';
import {createMercariHttpsRuntime} from './mercariBridge/webHttpRuntime';
import {openMercariWebHttpCookieReadOnly} from './mercariBridge/webHttpReadOnlyClient';
import {reserveWebHttpProductStopStart,webHttpSendPermitFresh} from './mercariBridge/webHttpSendReservation';
import {WEB_HTTP_SHOP_ID} from './mercariBridge/webHttpDraftJob';
import {resolveMercariMutationIdentity} from './mercariMutationIdentity';
export function mercariMarkdownObservation(inventoryId:string,product:ObservedProductRead):MarkdownObservation{
 if(product.status!=='STATUS_OPENED'||!product.inStock||product.variants.length!==1||product.variants[0].quantity<1||!Number.isSafeInteger(product.fields.price)||product.fields.price<300)throw Error('メルカリShopsの商品状態を確認してください。');
 const {price,...fields}=product.fields;
 const nonPrice={id:product.id,shopId:product.shopId,status:product.status,inStock:product.inStock,fields,variants:product.variants.map(variant=>Object.fromEntries(Object.entries(variant).filter(([key])=>key!=='stockSnapshotId')))};
 return {inventoryId,channel:'MERCARI_SHOPS',listingId:product.id,price,title:fields.name,quantity:product.variants[0].quantity,active:true,fingerprint:markdownFingerprint(nonPrice),checkedAt:new Date().toISOString()};
}
/** Reuse the observed full update schema; the only changed business field is price. */
export async function buildMarkdownMercariRequest(product:ObservedProductRead,newPrice:number,seed:number){
 if(!Number.isSafeInteger(newPrice)||newPrice<300||newPrice>9999999)throw Error('メルカリShopsの価格範囲外です。');
 const {buildObservedProductVisibilityRequest}=await import('./mercariBridge/webHttpObservedProductContract');
 const request=buildObservedProductVisibilityRequest(product,product.status,seed);if(!request)throw Error('更新形式を確認できません。');
 return {...request,variables:{...request.variables,input:{...request.variables.input,price:newPrice}}};
}
async function open(inventoryId:string,listingId:string){
 const runtime=createMercariHttpsRuntime();if(!runtime)throw Error('MERCARI_NOT_CONFIGURED');
 const session=await runtime.readSession();if(!session)throw Error('MERCARI_SESSION_EXPIRED');
 const binding=await resolveMercariMutationIdentity(inventoryId,listingId,runtime);if(!binding||binding.inventoryId!==inventoryId||binding.remoteProductId!==listingId||binding.shopId!==WEB_HTTP_SHOP_ID)throw Error('紐付けを確認できません。');
 const opened=await openMercariWebHttpCookieReadOnly(session);if(!opened.client)throw Error(opened.status==='AUTH_REQUIRED'?'MERCARI_AUTH_REQUIRED':'MERCARI_SESSION_UNVERIFIED');
 const shop=await opened.client.verifyTargetShop();if(!shop.shopMatched)throw Error(shop.status==='AUTH_REQUIRED'?'MERCARI_AUTH_REQUIRED':shop.status==='SHOP_MISMATCH'?'MERCARI_SHOP_MISMATCH':'MERCARI_SESSION_UNVERIFIED');
 const client=opened.client;
 let sku:string|null=binding.managementCode,variantId:string|null=null;
 const read=async()=>{if(session.expiresAtMs<=Date.now()+40000)throw Error('MERCARI_SESSION_EXPIRED');const current=await resolveMercariMutationIdentity(inventoryId,listingId,runtime);if(current.fingerprint!==binding.fingerprint||current.source!==binding.source||current.shopId!==binding.shopId||current.remoteProductId!==binding.remoteProductId)throw Error('紐付けが変更されています。');const result=await client.readProduct(listingId);if(result.status==='AUTH_REQUIRED')throw Error('MERCARI_AUTH_REQUIRED');const product=result.product;if(!product||product.id!==listingId||product.shopId!==binding.shopId||product.variants.length!==1)throw Error('商品識別を確認できません。');if(sku===null)sku=product.variants[0].skuCode;if(variantId===null)variantId=product.variants[0].id;if(product.variants[0].skuCode!==sku||product.variants[0].id!==variantId)throw Error('販売先のSKUまたはバリエーションが変更されています。');return product;};
 const saveVerified=async(status:'STATUS_OPENED'|'STATUS_UNOPENED')=>{if(binding.source==='native'&&binding.managementCode!==null)await runtime.saveVerifiedState({...binding,managementCode:binding.managementCode},status);};
 return {read,session,runtime,binding,saveVerified};
}
export type MarkdownMercariReconciliation={actor:string;price:number;fingerprint:string};
/** A restarted price job may confirm an already-applied native mutation, never send it again. */
export async function observeMarkdownMercari(inventoryId:string,listingId:string,reconcile?:MarkdownMercariReconciliation):Promise<MarkdownObservation>{
 const opened=await open(inventoryId,listingId),product=await opened.read(),observation=mercariMarkdownObservation(inventoryId,product);
 if(!reconcile?.actor||observation.price!==reconcile.price||observation.fingerprint!==reconcile.fingerprint)return observation;
 const pending=await opened.runtime.repository.getPendingProductStop(opened.binding.shopId,listingId);
 if(!pending)return observation;
 const attempt=await opened.runtime.repository.getAttempt(pending),fingerprint=observedProductContentFingerprint(product);
 if(!attempt||attempt.requestId!==pending||attempt.status!=='SEND_CLAIMED_RESULT_UNKNOWN'||attempt.inventoryId!==inventoryId||attempt.shopId!==opened.binding.shopId||attempt.remoteProductId!==listingId||attempt.requestedBy!==reconcile.actor||attempt.desiredProductStatus!==product.status||attempt.productContentFingerprint!==fingerprint)return observation;
 await opened.runtime.repository.verifyProductStop(pending,attempt.attemptId,opened.binding.shopId,listingId,fingerprint,new Date().toISOString(),product.status);
 await opened.saveVerified(product.status);
 return observation;
}
export async function executeMarkdownMercari(before:MarkdownObservation,newPrice:number,beforeSend:()=>Promise<void>,actor:string):Promise<MarkdownExecution>{
 if(before.channel!=='MERCARI_SHOPS'||!actor?.trim()||!Number.isSafeInteger(newPrice)||newPrice<300||newPrice>9999999||newPrice>=before.price||!before.active||!Number.isFinite(Date.parse(before.checkedAt))||Date.parse(before.checkedAt)>Date.now())return {status:'failed',message:'販売先・確認期限・価格範囲を確認してください。'};
 let queueReserved=false,claimed=false;
 let cleanup:(()=>Promise<void>)|undefined;
 try{
  const opened=await open(before.inventoryId,before.listingId),product=await opened.read(),observation=mercariMarkdownObservation(before.inventoryId,product);
  if(Date.now()-Date.parse(observation.checkedAt)>60000||Date.parse(observation.checkedAt)>Date.now()||observation.price!==before.price||observation.fingerprint!==before.fingerprint)throw Error('商品情報が変わりました。');
  const target={...product,fields:{...product.fields,price:newPrice}},fingerprint=observedProductContentFingerprint(target);
  const request=await buildMarkdownMercariRequest(product,newPrice,Date.now());
  const permit=await reserveWebHttpProductStopStart({...opened.binding,requestedBy:actor,productSnapshotId:product.snapshotId,productContentFingerprint:fingerprint,desiredProductStatus:product.status},randomUUID(),opened.runtime.repository);
  if(!permit.ok)return {status:'failed',message:'メルカリShopsで別の処理が進行中か、送信間隔の確認が必要です。価格は送信していません。'};
  cleanup=async()=>{if(claimed)return;const attempt=await opened.runtime.repository.getAttempt(permit.requestId);if(attempt?.status==='RESERVED_NO_SEND')await opened.runtime.repository.cancelUnclaimedProductStop(attempt);};
  const assertFresh=async()=>{const fresh=await opened.read();if(fresh.snapshotId!==product.snapshotId||fresh.variants[0].stockSnapshotId!==product.variants[0].stockSnapshotId||fresh.status!==product.status||fresh.inStock!==product.inStock||observedProductContentFingerprint(fresh)!==observedProductContentFingerprint(product)||!webHttpSendPermitFresh(permit,Date.now()))throw Error('送信前に商品または送信期限が変わりました。');};
  await assertFresh();
  await beforeSend();queueReserved=true;
  await opened.runtime.repository.claimMutationStart(permit.requestId,permit.attemptId,new Date().toISOString());claimed=true;
  await assertFresh();
  try{await fetch('https://mercari-shops.com/graphql',{method:'POST',redirect:'manual',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/json',Accept:'application/json',Origin:'https://mercari-shops.com',Cookie:opened.session.cookieHeader},body:JSON.stringify(request)});}catch{/* Read back this same product once. Never resend a lost response. */}
  const after=await opened.read();
  if(after.status!==product.status||!after.inStock||observedProductContentFingerprint(after)!==fingerprint)return {status:'unknown',message:'価格変更の結果を確認できません。再送せず販売先を確認してください。'};
  await opened.runtime.repository.verifyProductStop(permit.requestId,permit.attemptId,opened.binding.shopId,before.listingId,fingerprint,new Date().toISOString(),product.status);
  await opened.saveVerified(product.status);
  return {status:'succeeded'};
 }catch{return {status:queueReserved||claimed?'unknown':'failed',message:queueReserved||claimed?'価格変更の結果が不明です。再送せず確認してください。':'メルカリShopsの送信前確認に失敗しました。価格は送信していません。'};}
 finally{await cleanup?.().catch(()=>{});}
}
