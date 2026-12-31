import {exactListingInventoryIds} from '../../saleCandidates/listingMatch';
import 'server-only';
import {randomUUID} from 'node:crypto';
import {SaleBindingError} from './saleBindingError';
import {GetCommand,PutCommand,TransactWriteCommand,type TransactWriteCommandInput} from '@aws-sdk/lib-dynamodb';
import {econveniDatabase as db,ECONVENI_WORKFLOW_TABLE as table,econveniStore} from './runtimeStore';
import {EconveniHttpSession} from './httpSession';
import {withEconveniAccount} from './accountWorkflow';
import {econveniCredentialStore} from './credentials';
import {econveniFailure} from './failure';
import {getInventoryRaw,inventoryTable} from '@/lib/inventory/categoryPersistence';
import {stockCountTitle} from '@/lib/inventory/stockCountTitle';
import {getChannelListing} from '../service';
import {readBaseItem,claimBaseManual,finishBaseManual} from '../base/manualLifecycle';
import {setManualBaseStock} from '../base/adapter';
import {adjustmentFingerprint,adjustmentKey,runSaleAdjustment,saleAdjustmentQuantity,closedYahooPredecessor,physicalRemainingForAdjustment,type SaleAdjustment,type AdjustmentReceipt} from './saleAdjustmentCore';
import type {ExternalProduct,ExternalSnapshot} from './manualSyncModel';
import {selectManualLink,manualLinkKey} from './manualSyncModel';
import {readManualSync} from './manualSync';
import type {EcChannel,EcReview} from '../ecManagement';
import {manualLinkedStop} from './manualStop';
import {settledYahooContinuation} from '@/lib/saleCandidates/yahooSettlementContinuationServer';
import {readYahooPublicSaleEvidence} from '@/lib/saleCandidates/yahooPublicSaleEvidence';
async function requireClosedYahooPredecessor(id:string){if(!closedYahooPredecessor(await readYahooPublicSaleEvidence(id),id))throw Error('元のヤフオク出品が終了していません。落札済み分を保護するため再出品を止めました。');}
export async function saleAdjustmentStarted(request:SaleAdjustment){return !!(await db.send(new GetCommand({TableName:table,Key:{pk:adjustmentKey(request)},ConsistentRead:true}))).Item;}

export async function binding(id:string,channel?:EcChannel){
 const [item,data,workflow]=await Promise.all([getInventoryRaw(id),readManualSync(id),econveniStore(id).read()]);
 const link=selectManualLink(data,id,channel)??null;
 if(!item||item.isDeleted||item.deletedAt)throw new SaleBindingError('SALE_BINDING_INVENTORY_UNAVAILABLE');
 const productId=link?.productId??workflow?.save.productId;
 if(!productId)return null;
 if(workflow&&(['PENDING','VERIFY_REQUIRED'].includes(workflow.save.state)||Object.values(workflow.channels).some(c=>['PENDING','VERIFY_REQUIRED'].includes(c.state))))throw new SaleBindingError('SALE_BINDING_PENDING');
 const version=adjustmentFingerprint([productId,link?.revision??null,workflow?.revision??null]);
 const checks:NonNullable<TransactWriteCommandInput['TransactItems']>=[{ConditionCheck:{TableName:inventoryTable('Inventory'),Key:{id},ConditionExpression:'updatedAt=:v AND (attribute_not_exists(isDeleted) OR isDeleted=:no)',ExpressionAttributeValues:{':v':item.updatedAt,':no':false}}}];
 if(link){checks.push({ConditionCheck:{TableName:table,Key:{pk:manualLinkKey(link)},ConditionExpression:'revision=:r AND productId=:p AND (attribute_not_exists(disabled) OR disabled=:no)',ExpressionAttributeValues:{':r':link.revision,':p':productId,':no':false}}},{ConditionCheck:{TableName:table,Key:{pk:'ECONVENI#MANUAL_OWNER#'+productId},ConditionExpression:'inventoryId=:id',ExpressionAttributeValues:{':id':id}}});}
 if(workflow)checks.push({ConditionCheck:{TableName:table,Key:{pk:workflow.pk},ConditionExpression:'revision=:r',ExpressionAttributeValues:{':r':workflow.revision}}});
 return {item,link,workflow,productId,version,checks};
}
async function remember(remote:ExternalProduct){
 const key={pk:'ECONVENI#OBSERVED_CATALOG'},old=(await db.send(new GetCommand({TableName:table,Key:key,ConsistentRead:true}))).Item as ExternalSnapshot|undefined;
 const products=old?.products??[];
 const value={...key,version:randomUUID(),checkedAt:new Date().toISOString(),products:products.some(p=>p.productId===remote.productId)?products.map(p=>p.productId===remote.productId?remote:p):[...products,remote]};
 // Do not claim that all cached products were checked now. Their snapshot time remains unchanged.
 if(old)value.checkedAt=old.checkedAt;
 try{await db.send(new PutCommand({TableName:table,Item:value,ConditionExpression:old?'#v=:v':'attribute_not_exists(pk)',...(old?{ExpressionAttributeNames:{'#v':'version'},ExpressionAttributeValues:{':v':old.version}}:{})}));}
 catch(e){
  // Another catalog read won the cache race. Keep that snapshot; the caller still uses this live read.
  if((e as Error).name!=='ConditionalCheckFailedException')throw e;
 }
}
/** Focused live read before a sale confirmation. No name-based automatic linking or full-catalog polling. */
export async function refreshSaleBinding(id:string):Promise<ExternalProduct|null>{
 return (await reviewSaleBinding(id)).remote;
}
/** Share one authenticated, account-locked observation for all STOP preflights. Never executes a command. */
export async function reviewSaleBinding(id:string,actor?:string,stopChannels:EcChannel[]=[]):Promise<{productIds?:Partial<Record<EcChannel,string>>;remote:ExternalProduct|null;reviews:Partial<Record<EcChannel,EcReview>>}>{
 const b=await binding(id);if(!b)return {remote:null,reviews:{}};
 const session=new EconveniHttpSession();
 return withEconveniAccount(econveniStore(id),session,()=>econveniCredentialStore.credentials(),async()=>{
  const data=await readManualSync(id),remotes=new Map<string,ExternalProduct>(),reviews:Partial<Record<EcChannel,EcReview>>={};
  const remote=await session.readExternalProduct(b.productId);remotes.set(b.productId,remote);
  const channels={...remote.channels},productIds:Partial<Record<EcChannel,string>>={};
  for(const channel of ['BASE','YAHOO','MERCARI_SHOPS'] as const){
   const link=selectManualLink(data,id,channel),productId=link?.productId??b.productId;
   let observed=remotes.get(productId);if(!observed){observed=await session.readExternalProduct(productId);remotes.set(productId,observed);}
   if(observed.inventoryMarker&&observed.inventoryMarker!==id)throw new SaleBindingError('SALE_BINDING_INVENTORY_CHANGED',channel);
   const expected=link?.baseline[channel].listingId??(channel==='BASE'?null:b.workflow?.channels[channel].listingId);
   if(expected&&observed.channels[channel].listingId&&expected!==observed.channels[channel].listingId)throw new SaleBindingError('SALE_BINDING_LISTING_CHANGED',channel);
   channels[channel]=observed.channels[channel];productIds[channel]=productId;
   if(actor&&link&&stopChannels.includes(channel)&&(expected||observed.channels[channel].listingId)){const review=await manualLinkedStop(id,channel,actor,undefined,{session,remote:observed});if(review)reviews[channel]=review;}
  }
  for(const value of remotes.values())await remember(value);
  return {remote:{...remote,channels},reviews,productIds};
 });
}
export async function reviewSaleAdjustment(input:{candidateId:string;inventoryId:string;channel:'BASE'|'YAHOO';listingId:string;remaining:number;pack:number;inventoryVersion:string}):Promise<SaleAdjustment|null>{
 const b=await binding(input.inventoryId,input.channel);if(!b)return null;
 const session=new EconveniHttpSession();
 return withEconveniAccount(econveniStore(input.inventoryId),session,()=>econveniCredentialStore.credentials(),async()=>{
  const remote=await session.readExternalProduct(b.productId),{values}=await session.saleProductFields(b.productId);
  if(b.item.updatedAt!==input.inventoryVersion||remote.channels[input.channel].listingId!==input.listingId||remote.inventoryMarker&&remote.inventoryMarker!==input.inventoryId)throw Error('紐付けまたは在庫情報が変わりました。');
  const native=input.channel==='BASE'?await getChannelListing(input.inventoryId,'BASE'):null;
  if(native?.externalListingId&&native.externalListingId!==input.listingId||native?.status==='PUBLISHING')throw Error('BASEの紐付けまたは処理中の操作を確認してください。');
  const actual=input.channel==='BASE'?await readBaseItem(input.listingId):null;
  if(actual?.hasVariations)throw Error('バリエーション別の数量はBASEで変更してください。');
  const quantity=saleAdjustmentQuantity(input.channel,input.remaining,input.pack);
  if(input.channel==='YAHOO')await requireClosedYahooPredecessor(input.listingId);
  const fields:Record<string,string>={products_name:stockCountTitle(values.products_name,input.remaining),products_quantity:'1'};
  if(input.channel==='BASE'){fields.base_stock=String(quantity);fields.base_title=stockCountTitle(values.base_title,input.remaining);}
  // Both channels keep Yahoo's offered field at one; BASE stock is independent.
  if(Object.keys(fields).some(k=>typeof values[k]!=='string'))throw Error('eコンビニの入力項目を確認できません。');
  const beforeFields=Object.fromEntries(Object.keys(fields).map(k=>[k,values[k]]));
  const beforeTitle=actual?.title??remote.title,title=stockCountTitle(beforeTitle,input.remaining);
  const data={candidateId:input.candidateId,inventoryId:input.inventoryId,inventoryVersion:input.inventoryVersion,productId:b.productId,bindingVersion:b.version,channel:input.channel,listingId:input.listingId,price:remote.price,quantity,physicalRemaining:input.remaining,beforeQuantity:actual?.quantity??remote.quantity,title,beforeTitle,fields,beforeFields};
  return {...data,fingerprint:adjustmentFingerprint(data)};
 });
}
export async function executeSaleAdjustment(request:SaleAdjustment){
 const store=econveniStore(request.inventoryId),session=new EconveniHttpSession();
 try{return await withEconveniAccount(store,session,()=>econveniCredentialStore.credentials(),async()=>{
  const b=await binding(request.inventoryId,request.channel);if(!b)throw Error('紐付けがありません。');
  const settledSuccessor=b.item.updatedAt!==request.inventoryVersion&&request.channel==='BASE'&&await settledYahooContinuation(request.candidateId,request.inventoryId,request.inventoryVersion,physicalRemainingForAdjustment(request));
  return runSaleAdjustment(request,{
   read:async()=>((await db.send(new GetCommand({TableName:table,Key:{pk:adjustmentKey(request)},ConsistentRead:true}))).Item as AdjustmentReceipt)??null,
   checkBinding:async()=>{if(b.productId!==request.productId||b.version!==request.bindingVersion||b.item.updatedAt!==request.inventoryVersion&&!settledSuccessor)throw Error('紐付けまたは在庫が変更されています。');},
   observe:async(r,step)=>{
    const remote=await session.readExternalProduct(r.productId),id=remote.channels[r.channel].listingId;
    if(remote.inventoryMarker&&remote.inventoryMarker!==r.inventoryId)throw Error('在庫番号が変わりました。');
    if(step==='CLEAR'){await requireClosedYahooPredecessor(r.listingId);return {done:id===null&&remote.channels.YAHOO.state==='INACTIVE',safe:id===r.listingId};}
    if(step==='PUBLISH'){await requireClosedYahooPredecessor(r.listingId);return {done:!!id&&id!==r.listingId&&remote.channels.YAHOO.state==='ACTIVE'&&remote.quantity===1&&await session.verifyYahooPublication(id),safe:!id&&remote.channels.YAHOO.state==='INACTIVE',newListingId:id??undefined,newListingUrl:remote.channels.YAHOO.listingUrl??undefined};}
    if(r.channel==='BASE'&&id!==r.listingId||r.channel==='YAHOO'&&id!==null)throw Error('対象の出品IDが変わりました。');
    if(step==='EDIT'){const {values}=await session.saleProductFields(r.productId);return {done:Object.entries(r.fields).every(([k,v])=>values[k]===v),safe:Object.entries(r.beforeFields).every(([k,v])=>values[k]===v||values[k]===r.fields[k])};}
    const base=await readBaseItem(r.listingId);
    return {done:!base.hasVariations&&base.quantity===r.quantity&&base.title===r.title,safe:!base.hasVariations&&base.quantity===r.beforeQuantity&&base.title===r.beforeTitle};
   },
   commit:(old,next,reserve)=>store.commitSaleAdjustment(old,next,b.checks,reserve),
   send:async(r,step)=>{
    if(step==='CLEAR'){await requireClosedYahooPredecessor(r.listingId);await session.clearSoldYahooId(r.productId,r.listingId);return;}
    if(step==='EDIT'){const {values}=await session.saleProductFields(r.productId);if(!Object.entries(r.beforeFields).every(([k,v])=>values[k]===v||values[k]===r.fields[k]))throw Error('保存直前に商品情報が変わりました。');await session.updateSaleFields(r.productId,Object.fromEntries(Object.keys(r.fields).map(k=>[k,values[k]])),r.fields);return;}
    if(step==='STOCK'){
     const native=await getChannelListing(r.inventoryId,'BASE');
     if(native&&native.externalListingId!==r.listingId)throw Error('BASEの紐付けが変わりました。');
     const lock=native?await claimBaseManual(native):null;
     try{try{await setManualBaseStock(r.listingId,r.quantity,r.title);}catch{/* Read back a possibly successful request; never resend. */}const actual=await readBaseItem(r.listingId);if(actual.quantity!==r.quantity||actual.title!==r.title)throw Error('BASEの更新を確認できません。');if(native&&lock)await finishBaseManual(native,lock,{status:actual.visible?'ACTIVE':'PAUSED'});}
     catch(e){if(native&&lock)await finishBaseManual(native,lock,{status:'ERROR',lastError:'売却後の数量を確認してください。'}).catch(()=>{});throw e;}return;
    }
    await requireClosedYahooPredecessor(r.listingId);
    const remote=await session.readExternalProduct(r.productId);
    if(remote.channels.YAHOO.listingId||remote.channels.YAHOO.state!=='INACTIVE')throw Error('古い出品IDが残っています。');
    const {values}=await session.saleProductFields(r.productId);if(remote.price!==r.price||!Object.entries(r.fields).every(([k,v])=>values[k]===v))throw Error('出品前に金額・数量・商品名が変更されています。');
    const command=await session.publicationPreview({channel:'YAHOO',operation:'PUBLISH',productId:r.productId,title:r.fields.products_name,price:r.price});
    await session.executeCommand(command);
   },
   finish:async(receipt)=>{
    const remote=await session.readExternalProduct(request.productId),now=new Date().toISOString();
    const writes:NonNullable<TransactWriteCommandInput['TransactItems']>=[];
    if(request.channel==='YAHOO'){
     if(!receipt.newListingId||remote.channels.YAHOO.listingId!==receipt.newListingId)throw Error('新しい出品IDを確認できません。');
     if(b.link)writes.push({Put:{TableName:table,Item:{...b.link,pk:manualLinkKey(b.link),baseline:{...b.link.baseline,YAHOO:remote.channels.YAHOO},revision:b.link.revision+1},ConditionExpression:'revision=:r',ExpressionAttributeValues:{':r':b.link.revision}}});
     if(b.workflow?.save.productId===request.productId)writes.push({Put:{TableName:table,Item:{...b.workflow,revision:b.workflow.revision+1,updatedAt:now,approvals:{},channels:{...b.workflow.channels,YAHOO:{state:'SUCCEEDED',operation:'PUBLISH',remoteStatus:'ACTIVE',listingId:receipt.newListingId,listingUrl:receipt.newListingUrl,publishedAt:now}}},ConditionExpression:'revision=:r',ExpressionAttributeValues:{':r':b.workflow.revision}}});
    }
    const changed=new Set(writes.map(w=>w.Put?.Item?.pk));
    await db.send(new TransactWriteCommand({TransactItems:[...b.checks.filter(c=>!changed.has(c.ConditionCheck?.Key?.pk)),...writes,{Put:{TableName:table,Item:{...receipt,complete:true,revision:receipt.revision+1,updatedAt:now},ConditionExpression:'revision=:r',ExpressionAttributeValues:{':r':receipt.revision}}}]}));
    await remember(remote).catch(()=>{});
   },
  });
 });}catch(e){return econveniFailure(e);}
}

/** Resolve only an already-owned product from an authenticated order. Never claim a new owner. */
export async function baseOrderOwner(productId:string){
 if(!/^[1-9][0-9]{0,15}$/.test(productId))return;
 const owner=(await db.send(new GetCommand({TableName:table,Key:{pk:'ECONVENI#MANUAL_OWNER#'+productId},ConsistentRead:true}))).Item;
 if(typeof owner?.inventoryId==='string')return owner.inventoryId as string;
}
export async function refreshBaseOrderLink(id:string,productId:string,listing:string,name:string){
 const b=await binding(id),link=b?.link;
 if(!b||!link||link.disabled||link.productId!==productId||b.workflow&&b.workflow.save.productId!==productId||
   !name||String(b.item.name).replace(/^【在庫[0-9]+】\s*/,'')!==name)return false;
 const session=new EconveniHttpSession();
 return withEconveniAccount(econveniStore(id),session,()=>econveniCredentialStore.credentials(),async()=>{
  const data=await readManualSync();
  if(data.links.filter(l=>l.inventoryId===id&&!l.disabled).length!==1)return false;
  const remote=await session.readExternalProduct(productId);
  if(remote.productId!==productId||remote.title!==name||remote.inventoryMarker&&remote.inventoryMarker!==id||
    remote.channels.BASE.listingId!==listing)return false;
  const channels=['BASE','MERCARI_SHOPS','YAHOO'] as const;
  for(const channel of channels){
   const next=remote.channels[channel].listingId;
   if(!next&&link.baseline[channel].listingId)return false;
   if(next&&next!==link.baseline[channel].listingId&&
      (await exactListingInventoryIds(channel,next)).some(other=>other!==id))return false;
   if(next&&data.links.some(l=>!l.disabled&&l.inventoryId!==id&&l.baseline[channel].listingId===next))return false;
   if(next&&data.snapshot?.products.some(p=>p.productId!==productId&&p.channels[channel].listingId===next))return false;
  }
  if(channels.some(k=>remote.channels[k].listingId!==link.baseline[k].listingId)){
   const pk=manualLinkKey(link);
   const checks=b.checks.filter(x=>x.ConditionCheck?.Key?.pk!==pk);
   await db.send(new TransactWriteCommand({TransactItems:[...checks,{Update:{TableName:table,Key:{pk},
    ConditionExpression:'revision=:r AND productId=:p AND inventoryId=:id AND (attribute_not_exists(disabled) OR disabled=:no)',
    UpdateExpression:'SET baseline=:new, revision=:next, refreshedAt=:now',
    ExpressionAttributeValues:{':r':link.revision,':p':productId,':id':id,':no':false,':new':remote.channels,':next':link.revision+1,':now':new Date().toISOString()}
   }}]}));
  }
  await remember(remote);
  return true;
 });
}
