import {createHash} from 'node:crypto';
import type {EcChannel,EcReview} from './ecManagement';

export type WholesaleFinishTarget={channel:EcChannel;productId:string;listingId:string;linkKey?:string;linkRevision?:number;workflowFingerprint?:string;token?:string;claimToken?:string;done?:boolean;attempted?:boolean};
export type WholesaleFinishIdentity={inventoryId:string;inventoryVersion:string;mutationId:string;snapshotVersion:string;quantity:number;actor:string};
export type WholesaleFinishReceipt=WholesaleFinishIdentity & {pk:string;fingerprint:string;revision:number;targets:WholesaleFinishTarget[];state:'PENDING'|'DONE'|'REJECTED';updatedAt:string;resultUpdatedAt?:string;rejectionMessage?:string};
export const wholesaleFinishKey=(r:Pick<WholesaleFinishIdentity,'inventoryId'|'inventoryVersion'>)=>'ECONVENI#WHOLESALE_FINISH#'+r.inventoryId+'#'+createHash('sha256').update(r.inventoryVersion).digest('hex');
export const wholesaleFinishFingerprint=(r:WholesaleFinishIdentity)=>createHash('sha256').update(JSON.stringify([r.inventoryId,r.inventoryVersion,r.mutationId,r.snapshotVersion,r.quantity,r.actor])).digest('hex');
export interface WholesaleFinishPorts {
 read():Promise<WholesaleFinishReceipt|null>;
 check(receipt:WholesaleFinishReceipt):Promise<void>;
 commit(old:WholesaleFinishReceipt|null,next:WholesaleFinishReceipt):Promise<WholesaleFinishReceipt>;
 review(target:WholesaleFinishTarget,receipt:WholesaleFinishReceipt,reconcileOnly?:boolean,beforeSend?:()=>Promise<void>):Promise<EcReview>;
 refreshPrepared?(target:WholesaleFinishTarget,receipt:WholesaleFinishReceipt):Promise<EcReview|null>;
 finish(receipt:WholesaleFinishReceipt):Promise<string>;
}
export class WholesaleFinishUnconfirmed extends Error {}
export class WholesaleFinishRejected extends Error {}
/** Execution begins only after the user's final confirmation. Receipt identity
 * and each external token survive interrupted responses. No uncertain STOP is
 * converted to a fresh mutation or a second external send. */
export async function finishWholesale(identity:WholesaleFinishIdentity,targets:WholesaleFinishTarget[],p:WholesaleFinishPorts){
 let receipt:WholesaleFinishReceipt|null;
 try{receipt=await p.read();}catch{throw new WholesaleFinishUnconfirmed('前回の受付結果を取得できません。同じ受付内容で結果を確認してください。');}
 const fingerprint=wholesaleFinishFingerprint(identity);
 if(receipt&&receipt.fingerprint!==fingerprint&&receipt.state!=='REJECTED')throw new WholesaleFinishUnconfirmed('前回の業者間処理があります。同じ受付内容で結果を確認してください。');
 if(receipt?.state==='REJECTED'&&receipt.fingerprint===fingerprint)throw new WholesaleFinishRejected(receipt.rejectionMessage??'販売停止を送信せずに受付を終了しました。最新情報を再読み込みしてください。');
 if(receipt?.state==='DONE')return receipt.resultUpdatedAt!;
 try{
  if(!receipt||receipt.state==='REJECTED'){
   const previous=receipt;
   if(!targets.length||new Set(targets.map(t=>t.channel)).size!==targets.length||targets.some(t=>!t.productId||!t.listingId))throw Error('販売先の出品番号を一意に確認してください。');
   receipt={...identity,pk:wholesaleFinishKey(identity),fingerprint,targets,state:'PENDING',revision:0,updatedAt:''};
   await p.check(receipt);
   receipt=await p.commit(previous,receipt);
  }
  // Prepare every marketplace before sending the first STOP. Authentication,
  // identity and bid refusal therefore leave stock and categories intact.
  for(let index=0;index<receipt.targets.length;index++){
   const target=receipt.targets[index];if(target.done||target.attempted||target.claimToken)continue;
   await p.check(receipt);
   const review=target.token?await p.refreshPrepared?.(target,receipt):await p.review(target,receipt);
   if(!review)continue;
   if(review.status!=='DONE'&&(review.status!=='READY'||!review.token))throw Error(target.channel+'：'+review.message);
   const next=receipt.targets.map((t,i)=>i===index?{...t,...(review.status==='DONE'?{done:true}:{token:review.token})}:t);
   receipt=await p.commit(receipt,{...receipt,targets:next});
  }
  for(let index=0;index<receipt.targets.length;index++){
   const target=receipt.targets[index];await p.check(receipt);
   // A previously completed target is checked read-only. If it was resumed,
   // this immutable operation never authorizes another stop.
   const reconcileOnly=!!target.attempted||!!target.done;
   const beforeSend=async()=>{if(reconcileOnly)throw Error('停止は再送しません。');const updated=await p.commit(receipt!,{...receipt!,targets:receipt!.targets.map((t,i)=>i===index?{...t,attempted:true}:t)});Object.assign(receipt!,updated);};
   const review=await p.review(target.done?{...target,token:undefined}:target,receipt,reconcileOnly,beforeSend);
   if(review.status!=='DONE')throw Error(target.channel+'：'+review.message);
   if(!target.done)receipt=await p.commit(receipt,{...receipt,targets:receipt.targets.map((t,i)=>i===index?{...t,done:true}:t)});
  }
  await p.check(receipt);
  return await p.finish(receipt);
 }catch(error){
  if(error instanceof WholesaleFinishUnconfirmed)throw error;
  // A refusal before any send reservation is terminal. Fence it against a
  // concurrent sender before unlocking clients; a reserved/finished target
  // always remains reconcilable through the immutable original operation.
  try{
   const fresh=await p.read();
   if(!fresh)throw new WholesaleFinishRejected(error instanceof Error?error.message:'保存できませんでした。');
   if(fresh.fingerprint===fingerprint&&fresh.state==='PENDING'&&fresh.targets.every(t=>!t.attempted&&!t.done&&!t.claimToken)){
    const message=(error instanceof Error?error.message:'保存できませんでした。')+' 販売停止は送信していません。最新情報を再読み込みして確認してください。';
    await p.commit(fresh,{...fresh,state:'REJECTED',rejectionMessage:message});
    throw new WholesaleFinishRejected(message);
   }
  }catch(rejection){if(rejection instanceof WholesaleFinishRejected)throw rejection;}
  throw new WholesaleFinishUnconfirmed((error instanceof Error?error.message:'処理結果を確認できません。')+' 業者間への確定は未確認です。同じ受付内容で結果を確認してください。');
 }
}
