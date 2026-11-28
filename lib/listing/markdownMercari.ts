import type {MarkdownObservation} from './markdown';
import {markdownFingerprint,runMarkdownPriceOnly,type MarkdownExecution} from './markdownBase';
import type {ObservedProductRead} from './mercariBridge/webHttpObservedProductContract';
export function mercariMarkdownObservation(inventoryId:string,product:ObservedProductRead):MarkdownObservation{
 if(product.status!=='STATUS_OPENED'||!product.inStock||product.variants.length!==1||product.variants[0].quantity<1||!Number.isSafeInteger(product.fields.price)||product.fields.price<300)throw Error('メルカリShopsの商品状態を確認してください。');
 const {price,...fields}=product.fields;
 const nonPrice={id:product.id,shopId:product.shopId,status:product.status,inStock:product.inStock,fields,variants:product.variants.map(({stockSnapshotId,...rest})=>rest)};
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
 const {createMercariHttpsRuntime}=await import('./mercariBridge/webHttpRuntime');const runtime=createMercariHttpsRuntime();if(!runtime)throw Error('メルカリ接続がありません。');
 const binding=await runtime.readBinding(inventoryId);if(binding&&binding.remoteProductId!==listingId)throw Error('紐付けが変わりました。');
 const session=await runtime.readSession();if(!session)throw Error('メルカリ接続期限を確認してください。');
 const {openMercariWebHttpCookieReadOnly}=await import('./mercariBridge/webHttpReadOnlyClient');const opened=await openMercariWebHttpCookieReadOnly(session);if(!opened.client||!(await opened.client.verifyTargetShop()).shopMatched)throw Error('対象ショップを確認できません。');
 const client=opened.client;
 const read=async()=>{if(session.expiresAtMs<=Date.now()+40000)throw Error('接続期限を確認してください。');const product=(await client.readProduct(listingId)).product;if(!product||product.id!==listingId)throw Error('商品を確認できません。');return product;};
 return {read,session};
}
export async function observeMarkdownMercari(inventoryId:string,listingId:string):Promise<MarkdownObservation>{const opened=await open(inventoryId,listingId);return mercariMarkdownObservation(inventoryId,await opened.read());}
export async function executeMarkdownMercari(before:MarkdownObservation,newPrice:number,beforeSend:()=>Promise<void>):Promise<MarkdownExecution>{
 if(before.channel!=='MERCARI_SHOPS'||newPrice<300||newPrice>9999999)return {status:'failed',message:'販売先または価格範囲を確認してください。'};
 try{
  const opened=await open(before.inventoryId,before.listingId);let product:ObservedProductRead|null=null;
  return await runMarkdownPriceOnly(before,newPrice,beforeSend,{observe:async()=>{product=await opened.read();return mercariMarkdownObservation(before.inventoryId,product);},send:async()=>{
   if(!product||opened.session.expiresAtMs<=Date.now()+40000)throw Error('接続期限を確認してください。');
   const request=await buildMarkdownMercariRequest(product,newPrice,Date.now());
   await fetch('https://mercari-shops.com/graphql',{method:'POST',redirect:'manual',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/json',Accept:'application/json',Origin:'https://mercari-shops.com',Cookie:opened.session.cookieHeader},body:JSON.stringify(request)});
  }});
 }catch{return {status:'failed',message:'メルカリShopsの送信前確認に失敗しました。'};}
}
