import {createHash} from 'node:crypto';
import type {MarkdownObservation} from './markdown';
import type {BaseManualItem} from './base/manualLifecycle';
export const markdownFingerprint=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export type MarkdownExecution={status:'succeeded'|'failed'|'unknown';message?:string};
export async function runMarkdownPriceOnly(before:MarkdownObservation,newPrice:number,beforeSend:()=>Promise<void>,ports:{observe():Promise<MarkdownObservation>;send():Promise<void>}):Promise<MarkdownExecution>{
 let reserved=false;
 try{
  if(!Number.isSafeInteger(newPrice)||newPrice<=0||newPrice>=before.price||!before.active||!Number.isFinite(Date.parse(before.checkedAt))||Date.parse(before.checkedAt)>Date.now())return {status:'failed',message:'価格または確認情報を確認してください。'};
  const fresh=await ports.observe();
  if(fresh.inventoryId!==before.inventoryId||fresh.channel!==before.channel||fresh.listingId!==before.listingId||fresh.price!==before.price||fresh.fingerprint!==before.fingerprint||!fresh.active||!Number.isFinite(Date.parse(fresh.checkedAt))||Date.now()-Date.parse(fresh.checkedAt)>60000||Date.parse(fresh.checkedAt)>Date.now())return {status:'failed',message:'販売先の商品情報が変わったため送信していません。'};
  await beforeSend();reserved=true;
  try{await ports.send();}catch{/* A response can be lost after acceptance. Read once; never resend. */}
  const after=await ports.observe();
  if(after.inventoryId===before.inventoryId&&after.channel===before.channel&&after.listingId===before.listingId&&after.price===newPrice&&after.fingerprint===before.fingerprint&&after.active)return {status:'succeeded'};
  return {status:'unknown',message:'送信後の価格・商品情報を確認できません。再送せず確認してください。'};
 }catch{return {status:reserved?'unknown':'failed',message:reserved?'送信結果が不明です。再送せず確認してください。':'送信前の確認に失敗しました。価格は送信していません。'};}
}
export function baseMarkdownObservation(inventoryId:string,item:BaseManualItem):MarkdownObservation{
 if(item.hasVariations||!item.visible||!Number.isSafeInteger(item.price)||item.price<=0||!Number.isSafeInteger(item.quantity)||item.quantity<1)throw Error('BASEの商品状態を確認してください。');
 const {price,...nonPrice}=item;
 return {inventoryId,channel:'BASE',listingId:item.id,price,title:item.title,quantity:item.quantity,active:item.visible,fingerprint:markdownFingerprint(nonPrice),checkedAt:new Date().toISOString()};
}
export async function observeMarkdownBase(inventoryId:string,listingId:string):Promise<MarkdownObservation>{const {readBaseItem}=await import('./base/manualLifecycle');return baseMarkdownObservation(inventoryId,await readBaseItem(listingId));}
export async function executeMarkdownBase(before:MarkdownObservation,newPrice:number,beforeSend:()=>Promise<void>):Promise<MarkdownExecution>{
 if(before.channel!=='BASE')return {status:'failed',message:'販売先が一致しません。'};
 return runMarkdownPriceOnly(before,newPrice,beforeSend,{observe:()=>observeMarkdownBase(before.inventoryId,before.listingId),send:async()=>{const {editManualBasePrice}=await import('./base/adapter');await editManualBasePrice(before.listingId,newPrice);}});
}
