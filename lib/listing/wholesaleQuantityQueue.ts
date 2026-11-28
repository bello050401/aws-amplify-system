import 'server-only';
import {GetCommand,PutCommand,QueryCommand,TransactWriteCommand} from '@aws-sdk/lib-dynamodb';
import {CognitoIdentityProviderClient,AdminGetUserCommand,AdminListGroupsForUserCommand} from '@aws-sdk/client-cognito-identity-provider';
import {inventoryDdb as db,inventoryTable,getInventoryRaw,type InventoryTransaction} from '@/lib/inventory/categoryPersistence';
import {candidateConfig} from '@/lib/saleCandidates/store';
import {parseCustomFields} from '@/lib/inventory/customFieldsCodecCore';
import type {StockSplitResult} from '@/lib/inventory/stockSplitInput';
import {ECONVENI_WORKFLOW_TABLE as workflowTable} from './econveni/runtimeStore';
import type {ExternalProduct} from './econveni/manualSyncModel';
import {readBaseItem} from './base/manualLifecycle';
import {setManualBaseStock} from './base/adapter';
import {openWholesaleMercari,quantityProductTarget,type WholesaleMercariProof} from './wholesaleMercariStock';
import {observedProductContentFingerprint,type ObservedProductRead} from './mercariBridge/webHttpObservedProductContract';
import {observeWholesaleEconveni,withWholesaleEconveni,wholesaleEconveniFields,type WholesaleEconveniBefore} from './wholesaleEconveniStock';
import {runWholesaleQuantityJob,type WholesaleQuantityJob,type WholesaleQuantityTarget} from './wholesaleQuantityCore';
const queueTable=()=>process.env.SALE_CANDIDATES_TABLE||candidateConfig().tableName;
const jobKey=(mutationId:string)=>'WHOLESALE_QUANTITY:'+mutationId;
const stockKey=(id:string)=>({id:'AUTOMATION_STOCK_LOCK:'+id});
const targetKey=(target:WholesaleQuantityTarget)=>({pk:'ECONVENI#NATIVE_TARGET#'+target.productId+'#'+target.channel});
const sharedKey=(target:WholesaleQuantityTarget)=>({pk:'EC_MUTATION_TARGET#'+target.channel+'#'+target.listingId});
export function wholesaleQuantityWrites(input:{result:StockSplitResult;source:Record<string,unknown>;products:ExternalProduct[];bindingChecks:InventoryTransaction;actor:string;mutationId:string;mercariProofs?:Record<string,WholesaleMercariProof>}):InventoryTransaction{
 const {result,source,products,bindingChecks,actor,mutationId}=input,id=jobKey(mutationId);
 const targets:WholesaleQuantityTarget[]=products.flatMap(product=>(['BASE','MERCARI_SHOPS'] as const).flatMap(channel=>{
  const remote=product.channels[channel];if(remote.state!=='ACTIVE')return [];
  if(!remote.listingId)throw Error('販売先の出品番号を確認してください。');
  if(channel==='MERCARI_SHOPS'&&!input.mercariProofs?.[remote.listingId])throw Error('メルカリShopsの分割前確認がありません。在庫は分割していません。');
  const beforeQuantity=product.publicationQuantities?.[channel]??Number(source.quantity);
  if(!Number.isSafeInteger(beforeQuantity)||beforeQuantity!==source.quantity)throw Error('販売先ごとの出品数量と在庫数が一致しません。eコンビニで数量を確認し直してください。');
  return [{productId:product.productId,channel,listingId:remote.listingId,quantity:result.remainingQuantity,beforeQuantity:beforeQuantity!,price:product.price,state:'QUEUED' as const,...(channel==='MERCARI_SHOPS'?{mercariProof:input.mercariProofs?.[remote.listingId]}:{})}];
 }));
 if(new Set(targets.map(t=>t.channel+':'+t.listingId)).size!==targets.length)throw Error('販売先の紐付けが重複しています。');
 for(const product of products){const channels=targets.filter(t=>t.productId===product.productId).map(t=>t.channel as 'BASE'|'MERCARI_SHOPS');if(channels.length)targets.push({productId:product.productId,channel:'ECONVENI',ecChannels:channels,listingId:product.productId,quantity:result.remainingQuantity,beforeQuantity:Number(source.quantity),price:product.price,state:'QUEUED'});}
 const now=result.updatedAt;
 const job:WholesaleQuantityJob={id,inventoryId:result.sourceId,splitInventoryId:result.splitId,inventoryVersion:now,quantity:result.remainingQuantity,actor,targets,bindingChecks:bindingChecks.filter(check=>check.ConditionCheck?.Key?.pk!=='ECONVENI#OBSERVED_CATALOG'),state:'WHOLESALE_QUANTITY_ACTIVE',revision:0,createdAt:now,receivedAt:now,updatedAt:now,nextAt:0};
 return [
  {Put:{TableName:queueTable(),Item:job,ConditionExpression:'attribute_not_exists(id)'}},
  {Put:{TableName:queueTable(),Item:{...stockKey(result.sourceId),candidateId:id,saleStarted:true},ConditionExpression:'attribute_not_exists(candidateId)'}},
  ...targets.flatMap(target=>[targetKey(target),sharedKey(target)].map(key=>({Put:{TableName:workflowTable,Item:{...key,jobId:id,active:true},ConditionExpression:'attribute_not_exists(active) OR active=:no',ExpressionAttributeValues:{':no':false}}}))),
 ];
}
const getJob=async(id:string)=>(await db.send(new GetCommand({TableName:queueTable(),Key:{id},ConsistentRead:true}))).Item as WholesaleQuantityJob|undefined;
async function actorAuthorized(actor:string){const client=new CognitoIdentityProviderClient({region:process.env.AWS_REGION||'us-west-2'}),input={UserPoolId:process.env.USER_POOL_ID,Username:actor};const [user,groups]=await Promise.all([client.send(new AdminGetUserCommand(input)),client.send(new AdminListGroupsForUserCommand(input))]);return user.Enabled===true&&!!groups.Groups?.some(g=>['ADMIN','EDITOR'].includes(g.GroupName??''));}
function stockChecks(job:WholesaleQuantityJob):InventoryTransaction{return [
 {ConditionCheck:{TableName:inventoryTable('Inventory'),Key:{id:job.inventoryId},ConditionExpression:'updatedAt=:v AND quantity=:q AND attribute_not_exists(deletedAt) AND attribute_not_exists(outboundBatchId) AND attribute_not_exists(outboundArrivalBatchId)',ExpressionAttributeValues:{':v':job.inventoryVersion,':q':job.quantity}}},
 {ConditionCheck:{TableName:queueTable(),Key:stockKey(job.inventoryId),ConditionExpression:'candidateId=:j',ExpressionAttributeValues:{':j':job.id}}},
 ...job.bindingChecks as InventoryTransaction,
 ];}
export async function runPersistedWholesaleQuantity(job:WholesaleQuantityJob,reconcileOnly=false){
 if(reconcileOnly)job.targets=job.targets.map(target=>target.state==='ATTENTION'&&target.before?{...target,state:'SENDING'}:target);
 const mercari=new Map<string,Awaited<ReturnType<typeof openWholesaleMercari>>>();
 const openMercari=async(target:WholesaleQuantityTarget)=>{let port=mercari.get(target.listingId);if(!port){port=await openWholesaleMercari(job.inventoryId,target.listingId,target.mercariProof);mercari.set(target.listingId,port);}return port;};
 const validate=async()=>{const source=await getInventoryRaw(job.inventoryId);if(!source||source.updatedAt!==job.inventoryVersion||source.quantity!==job.quantity||source.saleEndDate||source.isDeleted||source.deletedAt||source.outboundBatchId||source.outboundArrivalBatchId||source.listingPartition==='MERGED')throw Error('数量分割後に在庫が更新されています。数量を再送せず確認してください。');if(!await actorAuthorized(job.actor))throw Error('依頼したアカウントの編集権限がありません。');};
 const save=async(index:number,state:WholesaleQuantityTarget['state'],reason?:string,before?:unknown,reserve=false)=>{
  const targets=job.targets.map((target,i)=>i===index?{...target,state,...(reason?{reason}:{}),...(before?{before}:{})}:target);
  const next={...job,targets,revision:job.revision+1,updatedAt:new Date().toISOString(),nextAt:state==='ATTENTION'?Date.now()+300000:0,state:state==='ATTENTION'?'WHOLESALE_QUANTITY_ATTENTION' as const:job.state};
  const writes:InventoryTransaction=[{Put:{TableName:queueTable(),Item:next,ConditionExpression:'revision=:r',ExpressionAttributeValues:{':r':job.revision}}}];
  if(reserve)writes.push(...stockChecks(job),...[targetKey(targets[index]),sharedKey(targets[index])].map(key=>({ConditionCheck:{TableName:workflowTable,Key:key,ConditionExpression:'jobId=:j AND active=:yes',ExpressionAttributeValues:{':j':job.id,':yes':true}}})));
  await db.send(new TransactWriteCommand({TransactItems:writes}));Object.assign(job,next);
 };
 await runWholesaleQuantityJob(job,{
  validate:async(_,target)=>{if(reconcileOnly)throw Error('RECONCILE_ONLY');await validate();if(target.channel==='ECONVENI'){const account=(await db.send(new GetCommand({TableName:workflowTable,Key:{pk:'ECONVENI#ACCOUNT'},ConsistentRead:true}))).Item;const nextAt=Number(account?.lastSentAt??0)+30000;if(nextAt>Date.now())throw Object.assign(Error('WAIT_INTERVAL'),{nextAt});}},
  observe:async(_,target)=>{
   if(target.channel==='ECONVENI')return observeWholesaleEconveni(job,target);
   if(target.channel==='BASE'){
    const actual=await readBaseItem(target.listingId),before=target.before as typeof actual|undefined;
    const matches=!actual.hasVariations&&actual.visible;
    const stable=!before||JSON.stringify({...actual,quantity:before.quantity})===JSON.stringify(before);
    return {done:!!before&&matches&&stable&&actual.quantity===target.quantity,safe:matches&&actual.quantity===target.beforeQuantity,before:actual};
   }
   const actual=await (await openMercari(target)).read(),before=target.before as ObservedProductRead|undefined;
   const matches=actual.status==='STATUS_OPENED'&&actual.inStock;
   const proofMatches=target.state!=='QUEUED'||!target.mercariProof||observedProductContentFingerprint(actual)===target.mercariProof.contentFingerprint;
   const done=!!before&&matches&&observedProductContentFingerprint(actual)===observedProductContentFingerprint(quantityProductTarget(before,target.quantity));
   if(done)await (await openMercari(target)).verify(before!,target.quantity,job.actor);
   return {done,safe:matches&&proofMatches&&actual.variants[0].quantity===target.beforeQuantity,before:actual};
  },
  reserve:async(_,index,before)=>save(index,'SENDING',undefined,before,true),
  send:async(_,target)=>{
   await validate();await db.send(new TransactWriteCommand({TransactItems:stockChecks(job)}));
   if(target.channel==='ECONVENI'){
    await withWholesaleEconveni(job,async(session,store)=>{
     const before=target.before as WholesaleEconveniBefore,remote=await session.readExternalProduct(target.productId);
     if(job.targets.filter(t=>t.productId===target.productId&&t.channel!=='ECONVENI').some(t=>remote.channels[t.channel as 'BASE'|'MERCARI_SHOPS'].listingId!==t.listingId))throw Error('出品番号が変わりました。');
     await store.commitWholesaleQuantity(null,{pk:'ECONVENI#WHOLESALE_QUANTITY#'+job.inventoryId+'#'+target.productId+'-'+job.id.slice('WHOLESALE_QUANTITY:'.length),inventoryId:job.inventoryId,revision:0,updatedAt:'',jobId:job.id,before,state:'SENDING'},stockChecks(job),true);
     await validate();await session.updateWholesaleStockFields(target.productId,before.fields,wholesaleEconveniFields(before.fields,target.quantity,target.ecChannels??[]));
    });return;
   }
   if(target.channel==='BASE'){
    const fresh=await readBaseItem(target.listingId),before=target.before as typeof fresh;
    if(JSON.stringify(fresh)!==JSON.stringify(before))throw Error('BASEの商品が送信前に変わりました。');
    await setManualBaseStock(target.listingId,target.quantity);return;
   }
   await (await openMercari(target)).send(target.before as ObservedProductRead,target.quantity,job.actor,async()=>{await validate();await db.send(new TransactWriteCommand({TransactItems:stockChecks(job)}));});
  },
  save:async(_,index,state,reason)=>save(index,state,reason),
  finish:async()=>{
   const source=await getInventoryRaw(job.inventoryId);if(!source||source.updatedAt!==job.inventoryVersion||source.quantity!==job.quantity)throw Error('在庫が更新されています。反映結果を確認してください。');
   const custom=parseCustomFields(source.customFields)??{},pending=custom.__belloWholesaleSplit as Record<string,unknown>|undefined;
   if(pending?.mutationId!==job.id.slice('WHOLESALE_QUANTITY:'.length))throw Error('数量反映の受付が変わりました。');
   const next={...job,state:'WHOLESALE_QUANTITY_DONE',revision:job.revision+1,updatedAt:new Date().toISOString()};
   const writes:InventoryTransaction=[
    {Put:{TableName:queueTable(),Item:next,ConditionExpression:'revision=:r',ExpressionAttributeValues:{':r':job.revision}}},
    {Update:{TableName:inventoryTable('Inventory'),Key:{id:job.inventoryId},UpdateExpression:'SET customFields=:custom, updatedAt=:now, listUpdatedAt=:now',ConditionExpression:'updatedAt=:v AND quantity=:q AND customFields=:before',ExpressionAttributeValues:{':custom':JSON.stringify({...custom,__belloWholesaleSplit:{...pending,state:'EC_QUANTITY_DONE',jobId:job.id}}),':v':job.inventoryVersion,':q':job.quantity,':before':source.customFields,':now':next.updatedAt}}},
    {Update:{TableName:queueTable(),Key:stockKey(job.inventoryId),UpdateExpression:'REMOVE candidateId',ConditionExpression:'candidateId=:j',ExpressionAttributeValues:{':j':job.id}}},
    ...job.targets.flatMap(target=>[targetKey(target),sharedKey(target)].map(key=>({Put:{TableName:workflowTable,Item:{...key,jobId:job.id,active:false},ConditionExpression:'jobId=:j',ExpressionAttributeValues:{':j':job.id}}}))),
   ];await db.send(new TransactWriteCommand({TransactItems:writes}));Object.assign(job,next);
  },
 });
}
export async function processWholesaleQuantityQueue(deadline:number){
 let processed=0;
 for(const state of ['WHOLESALE_QUANTITY_ACTIVE','WHOLESALE_QUANTITY_ATTENTION']){
  const cursorId='WHOLESALE_QUANTITY_CURSOR:'+state;
  const cursor=(await db.send(new GetCommand({TableName:queueTable(),Key:{id:cursorId},ConsistentRead:true}))).Item;
  const page=await db.send(new QueryCommand({TableName:queueTable(),IndexName:'ByState',ExclusiveStartKey:cursor?.cursor,KeyConditionExpression:'#s=:s',ExpressionAttributeNames:{'#s':'state'},ExpressionAttributeValues:{':s':state},Limit:30}));
  for(const indexed of page.Items??[]){
   if(Date.now()>deadline)break;
   const job=await getJob(indexed.id);if(!job||job.state!==state||job.nextAt>Date.now())continue;
   try{await runPersistedWholesaleQuantity(job,state==='WHOLESALE_QUANTITY_ATTENTION');processed++;}
   catch(error){
    const current=await getJob(job.id);if(!current)continue;
    const message=(error as Error).message;
    if(message==='RECONCILE_ONLY'&&current.targets.every(target=>target.state!=='ATTENTION')){
     await db.send(new PutCommand({TableName:queueTable(),Item:{...current,state:'WHOLESALE_QUANTITY_ACTIVE',nextAt:Date.now()+60000,revision:current.revision+1},ConditionExpression:'revision=:r',ExpressionAttributeValues:{':r':current.revision}}));continue;
    }
    if(message==='WAIT_INTERVAL'&&current.targets.every(target=>target.state!=='SENDING')){
     await db.send(new PutCommand({TableName:queueTable(),Item:{...current,nextAt:(error as {nextAt:number}).nextAt,revision:current.revision+1},ConditionExpression:'revision=:r',ExpressionAttributeValues:{':r':current.revision}}));continue;
    }
    if(current.state==='WHOLESALE_QUANTITY_ACTIVE')await db.send(new PutCommand({TableName:queueTable(),Item:{...current,state:'WHOLESALE_QUANTITY_ATTENTION',nextAt:Date.now()+300000,revision:current.revision+1,updatedAt:new Date().toISOString(),reason:'数量反映を確認してください。送信済みの処理は再送しません。'},ConditionExpression:'revision=:r',ExpressionAttributeValues:{':r':current.revision}}));
   }
  }
  await db.send(new PutCommand({TableName:queueTable(),Item:{id:cursorId,...(page.LastEvaluatedKey?{cursor:page.LastEvaluatedKey}:{})}}));
 }
 return processed;
}
