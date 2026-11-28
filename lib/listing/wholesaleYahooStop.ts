import 'server-only';
import {createHash} from 'node:crypto';
import {GetCommand,type TransactWriteCommandInput} from '@aws-sdk/lib-dynamodb';
import {inventoryTable,getInventoryRaw} from '@/lib/inventory/categoryPersistence';
import {runAutomaticYahooStop,automaticYahooStopKey,type AutomaticYahooStopReceipt,type AutomaticYahooStopBinding} from '@/lib/saleCandidates/automaticYahooStopCore';
import {readYahooRuntimeSession,yahooRuntimeConfig} from './yahooAuction/webHttpRuntime';
import {econveniDatabase as db,ECONVENI_WORKFLOW_TABLE as table,econveniStore} from './econveni/runtimeStore';
import {readManualSync} from './econveni/manualSync';
import {selectManualLink,manualLinkKey} from './econveni/manualSyncModel';
import {stopReceiptKey} from './econveni/manualStopCore';
import {EconveniHttpSession} from './econveni/httpSession';
import {withEconveniAccount} from './econveni/accountWorkflow';
import {econveniCredentialStore} from './econveni/credentials';
import {candidateConfig} from '@/lib/saleCandidates/store';
import type {WholesaleFinishReceipt,WholesaleFinishTarget} from './wholesaleFinishCore';
import type {EcReview} from './ecManagement';

type Checks=NonNullable<TransactWriteCommandInput['TransactItems']>;
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const get=async(TableName:string,Key:Record<string,string>)=>(await db.send(new GetCommand({TableName,Key,ConsistentRead:true}))).Item;
const version=(TableName:string,Key:Record<string,string>,r:Record<string,unknown>|undefined):Checks[number]=>({ConditionCheck:{TableName,Key,...(r?{ConditionExpression:'revision=:r',ExpressionAttributeValues:{':r':r.revision}}:{ConditionExpression:'attribute_not_exists('+Object.keys(Key)[0]+')'})}});
/** Wholesale purpose adapter for the existing direct no-fee cancellation.
 * Never uses eConveni's early-end command, never accepts fees or bids, and
 * never enables retired Yahoo writers. Uncertain sends only reconcile. */
export async function stopWholesaleYahoo(target:WholesaleFinishTarget,receipt:WholesaleFinishReceipt,reconcileOnly=false,authorize:()=>Promise<boolean>=async()=>false,reserveFullSend?:()=>Promise<void>):Promise<EcReview>{
 const base:EcReview={inventoryId:receipt.inventoryId,channel:'YAHOO',operation:'STOP',title:'',status:'BLOCKED',message:'ヤフオクの認証・出品番号・無入札・手数料なし取消を確認できません。業者間確定を保留しています。'};
 const request={candidateId:hash([receipt.pk,receipt.fingerprint]),inventoryId:receipt.inventoryId,inventoryVersion:receipt.inventoryVersion,externalId:target.listingId,purpose:'WHOLESALE' as const};
 const yahoo=await readYahooRuntimeSession();if(!yahoo.ok)return {...base,message:'ヤフオクのログイン状態を確認してください。業者間確定を保留しています。'};
 const store=econveniStore(receipt.inventoryId),session=new EconveniHttpSession();
 try{return await withEconveniAccount(store,session,()=>econveniCredentialStore.credentials(),async()=>{
  let checks:Checks=[];
  const load=async():Promise<AutomaticYahooStopBinding>=>{
   if(!await authorize())throw Error('EDIT_ACCESS_REQUIRED');
   const [item,manual,workflow,manualStop,legacy,finish]=await Promise.all([
    getInventoryRaw(receipt.inventoryId),readManualSync(receipt.inventoryId),store.read(),get(table,{pk:stopReceiptKey(receipt.inventoryId,'YAHOO')}),
    get(inventoryTable('YahooAuctionListing'),{inventoryId:receipt.inventoryId}),get(table,{pk:receipt.pk}),
   ]);
   if(!item||item.updatedAt!==receipt.inventoryVersion||item.isDeleted||item.deletedAt||item.saleEndDate||Number(item.quantity)!==receipt.quantity||finish?.fingerprint!==receipt.fingerprint||finish?.state!=='PENDING')throw Error('WHOLESALE_CHANGED');
   const link=selectManualLink(manual,receipt.inventoryId,'YAHOO'),productId=link?.productId??workflow?.save.productId;
   if(productId!==target.productId||link?.baseline.YAHOO.listingId&&link.baseline.YAHOO.listingId!==target.listingId||workflow&&(['PENDING','VERIFY_REQUIRED'].includes(workflow.save.state)||Object.values(workflow.channels).some(c=>['PENDING','VERIFY_REQUIRED'].includes(c.state))))throw Error('BINDING_UNCONFIRMED');
   if(!link&&workflow?.channels.YAHOO.listingId!==target.listingId)throw Error('BINDING_CHANGED');
   if(manualStop&&(!['READY','DONE'].includes(manualStop.state)||manualStop.listingId!==target.listingId))throw Error('PRIOR_STOP_UNCONFIRMED');
   const owner=link?await get(table,{pk:'ECONVENI#MANUAL_OWNER#'+productId}):undefined;
   if(link&&owner?.inventoryId!==receipt.inventoryId)throw Error('OWNER_CHANGED');
   const targetKey={pk:'ECONVENI#NATIVE_TARGET#'+productId+'#YAHOO'},native=await get(table,targetKey);
   if(native?.active===true)throw Error('PRIOR_NATIVE_UNCONFIRMED');
   let job:Record<string,unknown>|undefined;
   if(native?.jobId){job=await get(candidateConfig().tableName,{id:native.jobId});if(job?.phase!=='COMPLETE')throw Error('PRIOR_NATIVE_UNCONFIRMED');}
   const config=yahooRuntimeConfig();if(!config?.stateTable)throw Error('LEGACY_STATE_UNAVAILABLE');
   const legacyKey={pk:'INVENTORY#'+receipt.inventoryId},legacyState=await get(config.stateTable,legacyKey);
   if(legacy||legacyState)throw Error('LEGACY_WRITE_FENCE_REQUIRED');
   const remote=await session.readExternalProduct(productId);
   if(remote.productId!==productId||remote.inventoryMarker&&remote.inventoryMarker!==receipt.inventoryId||remote.channels.YAHOO.listingId!==target.listingId)throw Error('REMOTE_BINDING_CHANGED');
   checks=[
    {ConditionCheck:{TableName:inventoryTable('Inventory'),Key:{id:receipt.inventoryId},ConditionExpression:'updatedAt=:v AND quantity=:q AND attribute_not_exists(deletedAt) AND attribute_not_exists(outboundBatchId) AND attribute_not_exists(outboundArrivalBatchId)',ExpressionAttributeValues:{':v':receipt.inventoryVersion,':q':receipt.quantity}}},
    {ConditionCheck:{TableName:table,Key:{pk:receipt.pk},ConditionExpression:'revision=:r AND fingerprint=:f AND #s=:p',ExpressionAttributeNames:{'#s':'state'},ExpressionAttributeValues:{':r':finish.revision,':f':receipt.fingerprint,':p':'PENDING'}}},
    version(table,{pk:stopReceiptKey(receipt.inventoryId,'YAHOO')},manualStop),
    {ConditionCheck:{TableName:table,Key:targetKey,...(native?{ConditionExpression:'jobId=:j AND active=:no',ExpressionAttributeValues:{':j':native.jobId,':no':false}}:{ConditionExpression:'attribute_not_exists(pk)'})}},
    version(config.stateTable,legacyKey,legacyState),
    {ConditionCheck:{TableName:inventoryTable('YahooAuctionListing'),Key:{inventoryId:receipt.inventoryId},ConditionExpression:'attribute_not_exists(inventoryId)'}},
   ];
   if(link)checks.push({ConditionCheck:{TableName:table,Key:{pk:manualLinkKey(link)},ConditionExpression:'revision=:r AND productId=:p AND (attribute_not_exists(disabled) OR disabled=:no)',ExpressionAttributeValues:{':r':link.revision,':p':productId,':no':false}}},{ConditionCheck:{TableName:table,Key:{pk:'ECONVENI#MANUAL_OWNER#'+productId},ConditionExpression:'inventoryId=:id',ExpressionAttributeValues:{':id':receipt.inventoryId}}});
   if(workflow)checks.push(version(table,{pk:workflow.pk},workflow));
   if(job)checks.push({ConditionCheck:{TableName:candidateConfig().tableName,Key:{id:native!.jobId},ConditionExpression:'#p=:complete',ExpressionAttributeNames:{'#p':'phase'},ExpressionAttributeValues:{':complete':'COMPLETE'}}});
   return {...request,productId,bindingKind:'ECONVENI_ONLY',bindingVersion:hash([productId,link?.revision??null,workflow?.save.fingerprint??null,workflow?.channels.YAHOO.listingId??null,'ECONVENI_ONLY'])};
  };
  const binding=await load();
  if(!target.token&&!target.done){
   const observed=await yahoo.session.inspectListing(target.listingId);
   if(!observed.ok||!observed.value.owned||observed.value.auctionId!==target.listingId||!['open','cancelled','closed'].includes(observed.value.status)||[observed.value.bids,observed.value.bidders,observed.value.highestBidders].some(n=>n!==0))return {...base,message:'ヤフオクは無入札を確認できないため保留しています。入札のある出品を早期終了しません。'};
   return {...base,status:'READY',token:'WHOLESALE_NO_FEE',message:'無入札・手数料0円の取消を直前に再確認して停止します。有料・確認不能の場合は保留します。'};
  }
  const result=await runAutomaticYahooStop({...binding,...(reconcileOnly||target.done?{reconcileOnly:true}:{})},{
   read:async()=>await get(table,{pk:automaticYahooStopKey(request)}) as AutomaticYahooStopReceipt??null,
   check:async()=>{if(hash(await load())!==hash(binding))throw Error('BINDING_CHANGED');},
   observe:()=>yahoo.session.inspectListing(target.listingId),
   cancel:(expected,beforeSend)=>yahoo.session.cancelListingWithoutFee(target.listingId,expected,async()=>{await beforeSend();await reserveFullSend?.();if(hash(await load())!==hash(binding))throw Error('BINDING_CHANGED');}),
   commit:(old,next,reserve)=>store.commitWholesaleYahooStop(old,next,checks,reserve),
  });
  return {...base,status:result.status==='DONE'?'DONE':result.status==='WAIT'?'WAIT':'BLOCKED',nextAt:result.nextAt,message:result.message.replace(/売却登録は保存済みです。/g,'業者間確定は保留しています。')};
 });}catch{return base;}
}
