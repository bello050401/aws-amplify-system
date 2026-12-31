import 'server-only';
import {GetCommand} from '@aws-sdk/lib-dynamodb';
import {candidateStore} from '@/lib/saleCandidates/store';
import {readBaseStopEvidence} from '../base/manualLifecycle';
import {requireUnsoldTarget} from './salePageProtection';
import {binding} from './saleAdjustment';
import {withEconveniAccount} from './accountWorkflow';
import {econveniCredentialStore} from './credentials';
import {EconveniHttpSession,type NativeCommand} from './httpSession';
import {runManualStop,stopReceiptKey,stopFingerprint,type StopReceipt} from './manualStopCore';
import {ECONVENI_WORKFLOW_TABLE as table,econveniDatabase as db,econveniStore} from './runtimeStore';
import type {EcReview} from '../ecManagement';

export interface BaseStopRequest {
 candidateId:string;inventoryId:string;inventoryVersion:string;externalId:string;productId:string;reconcileOnly?:boolean;
}
export async function automaticBaseStop(req:BaseStopRequest):Promise<EcReview>{
 const {inventoryId:id,externalId:listingId,productId,candidateId}=req;
 const actor='BELLO_EC_BASE:'+candidateId;
 const blocked:EcReview={inventoryId:id,title:'',channel:'BASE',operation:'STOP',status:'BLOCKED',message:'BASEの売却元・出品番号・停止結果を確認できません。再送していません。'};
 if(!/^[a-f0-9]{64}$/.test(candidateId)||!/^\d+$/.test(productId)||!/^\d+$/.test(listingId))return blocked;
 const session=new EconveniHttpSession(),store=econveniStore(id);
 try{return await withEconveniAccount(store,session,()=>econveniCredentialStore.credentials(),async()=>{
  const b=await binding(id,'BASE');
  if(!b||b.productId!==productId||b.item.updatedAt!==req.inventoryVersion)return blocked;
  const check=async()=>{
   const c=await candidateStore().get(candidateId);
   if(c?.state!=='DONE'||!['MERCARI','YAHOO'].includes(c.channel)||c.result?.sourceId!==id||c.result.remainingQuantity!==0)throw Error('SALE_CHANGED');
   await requireUnsoldTarget(id,'BASE',listingId);
   const current=await binding(id,'BASE');
   if(current?.version!==b.version||current.item.updatedAt!==req.inventoryVersion)throw Error('BINDING_CHANGED');
   const remote=await session.readExternalProduct(productId);
   if(remote.productId!==productId||remote.inventoryMarker&&remote.inventoryMarker!==id||remote.channels.BASE.listingId!==listingId||remote.channels.BASE.state!=='ACTIVE')throw Error('BASE_TARGET_CHANGED');
  };
  const target={inventoryId:id,inventoryVersion:req.inventoryVersion,listingId,productId,linkRevision:b.link?.revision??0,title:String(b.item.name)};
  let cmd:NativeCommand|undefined;
  const run=(token?:string)=>runManualStop(target,'BASE',actor,{
   read:async()=>((await db.send(new GetCommand({TableName:table,Key:{pk:stopReceiptKey(id,'BASE')},ConsistentRead:true}))).Item as StopReceipt|undefined)??null,
   observe:async receipt=>{
    const remote=await session.readExternalProduct(productId),status=remote.channels.BASE;
    if(remote.productId!==productId||remote.inventoryMarker&&remote.inventoryMarker!==id||status.listingId&&status.listingId!==listingId)throw Error('BASE_TARGET_CHANGED');
    const actual=await readBaseStopEvidence(listingId);
    const absent=actual===null&&receipt?.actor===actor&&receipt.state!=='READY'&&status.state==='INACTIVE';
    return {listingId,title:actual?.title??remote.title,active:status.listingId===listingId&&status.state==='ACTIVE'&&actual?.visible===true,stopped:absent||actual?.visible===false,fingerprint:stopFingerprint([b.version,status,actual])};
   },
   preview:async()=>{await check();cmd=await session.nativePreview(productId,'BASE','STOP');},
   commit:(prev,next,reserve)=>store.commitManualStop(prev,next,b.checks,reserve),
   send:async()=>{if(!cmd)throw Error('NO_PREVIEW');await session.executeNative(cmd,check);return true;}
  },token,req.reconcileOnly);
  const review=await run();
  return review.status==='READY'&&review.token&&!req.reconcileOnly?run(review.token):review;
 });}catch(error){
  const e=error as {code?:string;readyAt?:number};
  return e.code==='WAIT_INTERVAL'?{...blocked,status:'WAIT',nextAt:e.readyAt,message:'eコンビニの送信間隔を待っています。'}:blocked;
 }
}
