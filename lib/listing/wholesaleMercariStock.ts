import 'server-only';
import {resolveMercariMutationIdentity} from './mercariMutationIdentity';
import {randomUUID} from 'node:crypto';
import {createMercariHttpsRuntime} from './mercariBridge/webHttpRuntime';
import {openMercariWebHttpCookieReadOnly} from './mercariBridge/webHttpReadOnlyClient';
import {buildObservedProductVisibilityRequest,observedProductContentFingerprint,type ObservedProductRead} from './mercariBridge/webHttpObservedProductContract';
import {reserveWebHttpProductStopStart,webHttpSendPermitFresh,webHttpProductStopRequestId} from './mercariBridge/webHttpSendReservation';

export type WholesaleMercariProof={identityFingerprint:string;contentFingerprint:string;skuCode:string;variantId:string};
export function quantityProductTarget(product:ObservedProductRead,quantity:number):ObservedProductRead{
 if(!Number.isSafeInteger(quantity)||quantity<1||product.variants.length!==1)throw Error('単一商品の数量を確認してください。');
 return {...product,variants:[{...product.variants[0],quantity}]};
}
/** Preserve every observed remote field, visibility, variant identity and snapshot. */
export async function openWholesaleMercari(inventoryId:string,listingId:string,proof?:WholesaleMercariProof){
 const runtime=createMercariHttpsRuntime();if(!runtime)throw Error('メルカリShopsの接続設定がありません。');
 const session=await runtime.readSession();if(!session)throw Error('メルカリShopsの接続期限が切れているか、接続を確認できません。在庫は分割していません。');
 const binding=await resolveMercariMutationIdentity(inventoryId,listingId,runtime);
 if(proof&&proof.identityFingerprint!==binding.fingerprint)throw Error('メルカリShopsの連携が確認後に変わりました。');
 let pinned=proof?{skuCode:proof.skuCode,variantId:proof.variantId}:null;
 const opened=await openMercariWebHttpCookieReadOnly(session,{});if(!opened.client||!((await opened.client.verifyTargetShop()).shopMatched))throw Error('メルカリShopsの店舗を確認できません。');
 const client=opened.client;
 const read=async()=>{
  const currentBinding=await resolveMercariMutationIdentity(inventoryId,listingId,runtime,{verifyRemote:false});
  if(currentBinding.fingerprint!==binding.fingerprint)throw Error('メルカリShopsの紐付けが変更されています。');
  const product=(await client.readProduct(listingId)).product;
  if(!product||product.id!==listingId||product.shopId!==binding.shopId||product.variants.length!==1||binding.source==='native'&&product.variants[0].skuCode!==binding.managementCode)throw Error('メルカリShopsの商品識別を確認できません。');
  const actual={skuCode:product.variants[0].skuCode,variantId:product.variants[0].id};
  if(pinned&&(actual.skuCode!==pinned.skuCode||actual.variantId!==pinned.variantId))throw Error('メルカリShopsのSKUまたは種類が変わりました。');pinned??=actual;
  return product;
 };
 return {read,identity:binding,verify:async(before:ObservedProductRead,quantity:number,actor:string)=>{
  const target=quantityProductTarget(before,quantity),fingerprint=observedProductContentFingerprint(target);
  const requestId=webHttpProductStopRequestId({...binding,requestedBy:actor,productSnapshotId:before.snapshotId,productContentFingerprint:fingerprint,desiredProductStatus:before.status});
  if(!requestId)throw Error('数量反映の受付を確認できません。');const attempt=await runtime.repository.getAttempt(requestId);
  if(attempt?.status==='SEND_CLAIMED_RESULT_UNKNOWN')await runtime.repository.verifyProductStop(requestId,attempt.attemptId,binding.shopId,listingId,fingerprint,new Date().toISOString(),before.status);
  if(attempt?.status==='RESERVED_NO_SEND')await runtime.repository.cancelUnclaimedProductStop(attempt);
  if(binding.source==='native')await runtime.saveVerifiedState({...binding,managementCode:binding.managementCode!},before.status);
 },send:async(before:ObservedProductRead,quantity:number,actor:string,check:()=>Promise<void>)=>{
  const target=quantityProductTarget(before,quantity);
  const permit=await reserveWebHttpProductStopStart({...binding,requestedBy:actor,productSnapshotId:before.snapshotId,productContentFingerprint:observedProductContentFingerprint(target),desiredProductStatus:before.status},randomUUID(),runtime.repository);
  if(!permit.ok)throw Error('メルカリShopsの数量変更の送信準備ができません。結果を確認してください。');
  const fresh=await read();
  if(fresh.snapshotId!==before.snapshotId||fresh.variants[0].stockSnapshotId!==before.variants[0].stockSnapshotId||fresh.status!==before.status||observedProductContentFingerprint(fresh)!==observedProductContentFingerprint(before))throw Error('送信前にメルカリShopsの商品が更新されています。');
  await check();
  if(!webHttpSendPermitFresh(permit,Date.now())||session.expiresAtMs<Date.now()+10000)throw Error('送信期限が切れています。');
  await runtime.repository.claimMutationStart(permit.requestId,permit.attemptId,new Date().toISOString());
  await check();
  const request=buildObservedProductVisibilityRequest(target,before.status,Math.random());if(!request)throw Error('数量変更の内容を確認できません。');
  await fetch('https://mercari-shops.com/graphql',{method:'POST',redirect:'manual',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/json',Accept:'application/json',Origin:'https://mercari-shops.com',Referer:`https://mercari-shops.com/seller/shops/${binding.shopId}/products/${listingId}`,Cookie:session.cookieHeader},body:JSON.stringify(request)});
 }};
}

/** No photo copy, inventory write or native-link adoption occurs during preflight. */
export async function preflightWholesaleMercari(inventoryId:string,listingIds:string[],quantity:number):Promise<Record<string,WholesaleMercariProof>>{
 const proofs:Record<string,WholesaleMercariProof>={};
 for(const listingId of [...new Set(listingIds)]){
  const port=await openWholesaleMercari(inventoryId,listingId),product=await port.read();
  if(product.status!=='STATUS_OPENED'||!product.inStock||product.variants[0].quantity!==quantity)throw Error('メルカリShopsの現在数量・販売状態が在庫と一致しません。在庫は分割していません。');
  proofs[listingId]={identityFingerprint:port.identity.fingerprint,contentFingerprint:observedProductContentFingerprint(product),skuCode:product.variants[0].skuCode,variantId:product.variants[0].id};
 }
 return proofs;
}
