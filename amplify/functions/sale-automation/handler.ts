import {tradeContext,approvedTrade} from '../../../lib/saleCandidates/tradeAssessment';
import type {InventoryTransaction} from '../../../lib/inventory/categoryPersistence';
import {pageAllocation} from '../../../lib/saleCandidates/sharedPageServer';
import {baseOrderOwner,refreshBaseOrderLink} from '../../../lib/listing/econveni/saleAdjustment';
import {attachRecorded} from './recorded';
import {recentRecorded,recoverHeld} from '../../../lib/saleCandidates/recordedContinuation';
import {readSaleStock} from '@/lib/saleCandidates/saleStockServer';
import {randomUUID} from 'node:crypto';
import {GetCommand,PutCommand,QueryCommand,UpdateCommand,type QueryCommandInput} from '@aws-sdk/lib-dynamodb';
import {S3Client} from '@aws-sdk/client-s3';
import {LambdaClient,InvokeCommand} from '@aws-sdk/client-lambda';
import {inventoryDdb as db,inventoryTable,getInventoryRaw} from '../../../lib/inventory/categoryPersistence';
import {createCandidateStore} from '../../../lib/saleCandidates/storeCore';
import {automaticSaleDecision} from '../../../lib/saleCandidates/automationPolicy';
import {runAutomaticSale,type AutomationJob} from '../../../lib/saleCandidates/automationCore';
import {exactListingInventoryIds} from '../../../lib/saleCandidates/listingMatch';
import {getEcListingCatalogCore} from '../../../lib/listing/ecCatalogCore';
import {verifyRecordedStops,reviewPostSaleCore,executePostSaleCore,type PostSalePorts} from '../../../lib/saleCandidates/postSaleCore';
import {stopListing} from '../../../lib/listing/stopService';
import {automaticMercariRemoval} from '../../../lib/listing/econveni/automaticMercariRemoval';
import {syncShopStock} from '../../../lib/listing/econveni/shopStock';
import {automaticBaseStop} from '../../../lib/listing/econveni/automaticBaseStop';
import {automaticYahooStop} from '../../../lib/listing/econveni/automaticYahooStop';
import {createSoldOutService} from '../../../lib/inventory/soldOutCore';
import {createYahooPaymentStockPorts} from '../../../lib/saleCandidates/yahooPaymentStock';
import {yahooPaymentPlan} from '../../../lib/saleCandidates/yahooPaymentModel';
import {parseBaseOrder} from '../../../lib/saleCandidates/baseOrders';
import {getAccessToken} from '../../../lib/base/oauth';
import type {SaleCandidate} from '../../../lib/saleCandidates/model';
import {canReclassifyRecordedSale,canRecoverMissingBinding,shouldSeedAutomation} from '../../../lib/saleCandidates/automationEligibility';
import {runPostSaleJob,postSaleJobSaveRequest,type PostSaleJob} from '../../../lib/saleCandidates/postSaleQueueCore';
import type {PostSalePlan} from '../../../lib/saleCandidates/postSaleModel';
import {ECONVENI_WORKFLOW_TABLE} from '../../../lib/listing/econveni/runtimeStore';
import {processWholesaleQuantityQueue} from '../../../lib/listing/wholesaleQuantityQueue';
import {processNativeQueue} from '../../../lib/listing/econveni/nativeQueue';
import {processMarkdownQueue} from '../../../lib/listing/markdownQueue';
import {runCatalogMaintenance} from './maintenance';
import {ensureAutomaticSaleBinding} from '../../../lib/saleCandidates/saleBinding';
import {claimAutomationStock,releaseAutomationStock,automationStockGuard} from '../../../lib/saleCandidates/automationStockLock';
import {resolveMercariSale,verifyMercariSale,postSaleMercariComplete,pendingDesktopStockRecovery,holdRecordedMercariIdentification} from '../../../lib/saleCandidates/desktopJobs';
import {createRecordedMercariSaleGuard,MERCARI_RECORDED_SALE_REASON} from '../../../lib/saleCandidates/recordedMercariSale';
import {completeYahooSaleFacts} from '../../../lib/saleCandidates/yahooSaleFactsServer';
import {reportSaleAutomationFailure} from '../../../lib/saleCandidates/errorReporting';
import {probeDesktopWake} from '../../../lib/saleCandidates/desktopWakeProbe';
import {createDesktopWakePublisher} from '../../../lib/saleCandidates/desktopWakePublisher';

import {createRecordedChannelSaleGuard,CHANNEL_RECORDED_SALE_REASON} from '../../../lib/saleCandidates/recordedChannelSale';
import {createSaleOfficeOutbox} from '../../../lib/saleCandidates/officeWorkflowServer';

const required=(name:string)=>{const v=process.env[name];if(!v)throw Error('SALE_CONFIGURATION_MISSING');return v;};
const table=()=>required('SALE_CANDIDATES_TABLE');
const actor='BELLO_SALE_AUTOMATION';
const ec:PostSalePorts={readStock:readSaleStock,automatic:true,mercariRemovalEnabledAt:process.env.MERCARI_SALE_REMOVAL_ENABLED_AT,automaticMercariRemoval,automaticYahooStop,automaticBaseStop,releaseStock:(id,candidate)=>releaseAutomationStock(db,table(),id,candidate),desktopMercari:syncShopStock,desktopMercariComplete:postSaleMercariComplete,catalog:id=>getEcListingCatalogCore('ADMIN',id),reviewStop:stopListing,executeStop:(r,a)=>stopListing(r.inventoryId,r.channel,a,r.token)};
const confirmedEc:PostSalePorts={...ec,automatic:false,background:true};
const machineErrors=new Set(['MERCARI_ORDER_ALREADY_RECORDED','MERCARI_RECORDED_SALE_CHECK_UNAVAILABLE','CHANNEL_ORDER_ALREADY_RECORDED','CHANNEL_RECORDED_SALE_CHECK_UNAVAILABLE','BASE_ORDER_VERIFY_FAILED','BASE_ORDER_CHANGED','YAHOO_SALE_AUTH_REQUIRED','YAHOO_SALE_ACCESS_DENIED','YAHOO_SALE_RATE_LIMITED','YAHOO_SALE_FORM_CHANGED','YAHOO_SALE_READ_UNAVAILABLE','SALE_RESULT_UNCONFIRMED','SALE_SKU_FAILED','SALE_CONFIGURATION_MISSING','AUTH_REQUIRED','ADDITIONAL_AUTH','SESSION_EXPIRED','RATE_LIMITED','VERIFY_REQUIRED','STATE_UNAVAILABLE','WAIT_INTERVAL','BUSY_OR_STOPPED']);
const safeCode=(e:unknown)=>{const error=e as {code?:string;name?:string;message?:string};if(error?.message&&machineErrors.has(error.message))return error.message;const v=error?.code||error?.name;return v&&/^[A-Za-z0-9_]{1,64}$/.test(v)?v:'UNCONFIRMED';};
async function get(id:string){return (await db.send(new GetCommand({TableName:table(),Key:{id},ConsistentRead:true}))).Item;}
async function freshBase(c:SaleCandidate):Promise<SaleCandidate>{
 if(c.channel!=='BASE')return c;
 if(c.source!=='BASE_API'||!/^[A-Za-z0-9_-]{1,128}$/.test(c.orderId))return c;
 const token=await getAccessToken();
 const r=await fetch('https://api.thebase.in/1/orders/detail/'+encodeURIComponent(c.orderId),{headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error('BASE_ORDER_VERIFY_FAILED');
 const raw=await r.json(); // Buyer fields stay only in this request's memory.
 if(raw.order?.dispatch_status==='cancelled'||Number(raw.order?.cancelled)>0)return {...c,baseDispatchStatus:'cancelled'};
 const fresh=parseBaseOrder(raw).find(x=>x.id===c.id);
 if(!fresh||fresh.externalListingId!==c.externalListingId||fresh.quantity!==c.quantity||fresh.unitPrice!==c.unitPrice||fresh.orderLineId!==c.orderLineId)throw Error('BASE_ORDER_CHANGED');
 return {...fresh,state:c.state,updatedAt:c.updatedAt,createdAt:c.createdAt,receivedAt:c.receivedAt};
}
export async function handler(event?:{mode?:string;ids?:unknown}){
 if(event?.mode==='DESKTOP_WAKE_PROBE')return probeDesktopWake(createDesktopWakePublisher(required('DESKTOP_WAKE_GRAPHQL_URL'),process.env.AWS_REGION||'us-west-2'));
 if(event?.mode==='CATALOG_MAINTENANCE')return runCatalogMaintenance();
 const started=Date.now(),config=await get('AUTOMATION_CONFIG');
 const office=createSaleOfficeOutbox(db,table(),inventoryTable('Inventory'),ECONVENI_WORKFLOW_TABLE,process.env.ZAICO_TRANSITION_TABLE_NAME);
 const officeRefresh=async(id:string,seed=false)=>{try{await office.refresh(id,seed)}catch{console.warn('SALE_OFFICE_RECHECK_REQUIRED')}};
 if(event?.mode==='OFFICE_SALE_RECONCILE'){
  const ids=Array.isArray(event.ids)?[...new Set(event.ids)].filter((id):id is string=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)).slice(0,20):[];
  for(const id of ids)await office.refresh(id,true,true);
  return {mode:'OFFICE_SALE_RECONCILE',requested:ids.length};
 }
 const recordedMercariSale=createRecordedMercariSaleGuard(db,inventoryTable('Inventory'));
 const recordedChannelSale=createRecordedChannelSaleGuard(db,inventoryTable('Inventory'),table());
 const recordedSale=async(c:SaleCandidate,beforeMutation=false)=>{
  if(await recordedChannelSale(c,beforeMutation))return true;
  if(!await recordedMercariSale(c,beforeMutation))return false;
  await holdRecordedMercariIdentification(c);return true;
 };
 if(event?.mode==='PREVIEW'){
  // Private IAM invocation for deployment checks; no sale, EC command, or journal writes.
  const store=createCandidateStore(db,table()),fees=await store.config();
  const page=await db.send(new QueryCommand({TableName:table(),IndexName:'ByState',KeyConditionExpression:'#s=:s',ExpressionAttributeNames:{'#s':'state'},ExpressionAttributeValues:{':s':'PENDING'},Limit:20}));
  const rows=[];
  for(const row of page.Items??[]){try{const c=await freshBase(row as SaleCandidate),ids=c.channel!=='DIRECT'?await exactListingInventoryIds(c.channel==='MERCARI'?'MERCARI_SHOPS':c.channel,c.externalListingId??''):[];
   const decision=await recordedChannelSale(c)?{kind:'REVIEW' as const,reason:CHANNEL_RECORDED_SALE_REASON}:await recordedMercariSale(c)?{kind:'REVIEW' as const,reason:MERCARI_RECORDED_SALE_REASON}:automaticSaleDecision(c,ids,ids.length===1?(await getInventoryRaw(ids[0])??null):null,fees,config?.enabledAt??new Date().toISOString());
   rows.push({candidateId:c.id,channel:c.channel,matches:ids.length,decision:decision.kind,reason:'reason'in decision?decision.reason:null});
  }catch(e){rows.push({candidateId:row.id,error:safeCode(e)});}}
  return {mode:'PREVIEW',enabled:config?.enabled===true,rows,more:!!page.LastEvaluatedKey,photoStorageConfigured:!!process.env.PHOTO_REGISTRATION_TABLE_NAME&&!!process.env.PHOTO_REGISTRATION_BUCKET_NAME};
 }
 const owner=randomUUID();
 try{await db.send(new UpdateCommand({TableName:table(),Key:{id:'AUTOMATION_LOCK'},UpdateExpression:'SET ownerId=:o,expiresAt=:e',ConditionExpression:'attribute_not_exists(expiresAt) OR expiresAt<:n',ExpressionAttributeValues:{':o':owner,':e':started+240000,':n':started}}));}
 catch(e){if((e as Error).name==='ConditionalCheckFailedException')return {busy:true};throw e;}
 let processed=0,complete=0,attention=0;
 try{
  const ownerStep=event?.mode==='OFFICE_OWNER_STEP';
  const direct=event?.mode==='NEW_MAIL'||ownerStep;
  if(!direct)try{await office.recover(started+10000)}catch{console.warn('SALE_OFFICE_RECHECK_REQUIRED')}
  let queuedProcessed=0;
  if(!direct){
  if(event?.mode==='EC_MARKDOWN')return {markdownProcessed:await processMarkdownQueue(started+40000)};
  const nativeProcessed=await processNativeQueue(started+40000);
  const wholesaleQuantityProcessed=await processWholesaleQuantityQueue(started+60000);
  if(event?.mode==='EC_NATIVE')return {nativeProcessed,wholesaleQuantityProcessed};
  await processMarkdownQueue(started+100000);
  // Staff-confirmed work is independent of mail auto-sale. The persisted request is the authority.
  const queueCursor=await get('POST_SALE_CURSOR');
  const queued=await db.send(new QueryCommand({TableName:table(),IndexName:'ByState',KeyConditionExpression:'#s=:s',ExpressionAttributeNames:{'#s':'state'},ExpressionAttributeValues:{':s':'SALE_EC_ACTIVE'},Limit:20,ExclusiveStartKey:queueCursor?.cursor as QueryCommandInput['ExclusiveStartKey']}));
  for(const indexed of queued.Items??[]){
   if(Date.now()-started>100000)break;
   // GSI may lag. Read the exact durable request before acting.
   const job=await get(indexed.id) as PostSaleJob|undefined;
   if(!job||job.state!=='SALE_EC_ACTIVE'||job.nextAt>Date.now())continue;
   let manualVersion=job.version;
   try{await runPostSaleJob(job,{
    now:Date.now,
    read:async()=> (await db.send(new GetCommand({TableName:ECONVENI_WORKFLOW_TABLE,Key:{pk:'SALE_EC#'+job.candidateId},ConsistentRead:true}))).Item as PostSalePlan|undefined,
    execute:p=>executePostSaleCore(confirmedEc,p.candidateId,job.actor,job.token,true,job.terms),
    complete:async p=>{const c=await createCandidateStore(db,table()).get(p.candidateId);if(c?.result&&!c.result.quantityDeferred)await releaseAutomationStock(db,table(),p.sourceId,p.candidateId);await officeRefresh(p.candidateId,true);},
    save:async value=>{const write=postSaleJobSaveRequest(table(),value,{token:job.token,version:manualVersion});await db.send(new PutCommand(write));manualVersion=write.Item!.version as string;value.version=manualVersion;},
    attention:async(p,reason)=>{await db.send(new UpdateCommand({TableName:ECONVENI_WORKFLOW_TABLE,Key:{pk:'SALE_EC#'+p.id},UpdateExpression:'SET #s=:attention,#e=:reason,updatedAt=:now',ConditionExpression:'#t=:t AND #s=:old',ExpressionAttributeNames:{'#t':'token','#s':'state','#e':'error'},ExpressionAttributeValues:{':t':job.token,':old':p.state,':attention':'ATTENTION',':reason':reason,':now':new Date().toISOString()}}));},
   });queuedProcessed++;}catch(e){console.error('POST_SALE_WORKER_FAILED',{code:safeCode(e)});}
  }
  await db.send(new PutCommand({TableName:table(),Item:{id:'POST_SALE_CURSOR',...(queued.LastEvaluatedKey?{cursor:queued.LastEvaluatedKey}:{})}}));
  await db.send(new PutCommand({TableName:table(),Item:{id:'POST_SALE_STATUS',lastRunAt:new Date().toISOString(),processed:queuedProcessed,durationMs:Date.now()-started}}));
  }
  if(event?.mode==='POST_SALE'||!config?.enabled||!Number.isFinite(Date.parse(config.enabledAt)))return {queuedProcessed,enabled:config?.enabled===true};
  const store=createCandidateStore(db,table()),fees=await store.config();
  const stock=createYahooPaymentStockPorts({db,table:inventoryTable,s3:new S3Client({}),inventoryBucket:required('INVENTORY_BUCKET'),photoTable:required('PHOTO_REGISTRATION_TABLE_NAME'),photoBucket:required('PHOTO_REGISTRATION_BUCKET_NAME'),nextSku:async()=>{
   const r=await new LambdaClient({}).send(new InvokeCommand({FunctionName:required('GENERATE_SKU_FUNCTION_NAME'),Payload:Buffer.from('{}')}));const sku=JSON.parse(Buffer.from(r.Payload??[]).toString());if(r.FunctionError||typeof sku!=='string'||!/^B\d+$/.test(sku))throw Error('SALE_SKU_FAILED');return sku;
  }});
  const jobs=new Map<string,AutomationJob>();
  const enabledAt=config.enabledAt;
  async function seed(row:Record<string,unknown>){
     if(typeof row.id!=='string'||typeof row.receivedAt!=='string')return;
     if(!shouldSeedAutomation(row as SaleCandidate,enabledAt))return;

     const id='AUTO:'+row.id,old=await get(id);
     if(old){
      if(old.officeOwner&&old.candidateId===row.id&&old.state==='SALE_AUTO_ATTENTION'&&old.reason==='SET_REVIEW'&&old.phase==='REVIEW'&&!old.saleAt&&!old.trade&&!old.retryRequested&&row.state==='PENDING'&&!row.result&&Date.parse(row.receivedAt)>Date.now()-86400000){
       jobs.set(id,{...old,state:'SALE_AUTO_ACTIVE',nextAt:0} as AutomationJob);
      }
      if(old.state==='SALE_AUTO_ACTIVE'&&old.candidateId===row.id&&(!old.nextAt||old.nextAt<=Date.now()))jobs.set(id,old as AutomationJob);
      return;
     }
     await officeRefresh(row.id,true);
     const now=new Date().toISOString(),job:AutomationJob={id,candidateId:row.id,officeOwner:Date.parse(row.receivedAt)>=Date.parse('2026-12-31T10:40:00Z'),state:'SALE_AUTO_ACTIVE',phase:'IDENTIFY',createdAt:now,updatedAt:now,receivedAt:row.receivedAt,attempts:0,version:randomUUID()};
     try{await db.send(new PutCommand({TableName:table(),Item:job,ConditionExpression:'attribute_not_exists(id)'}));jobs.set(job.id,job);}catch(e){if((e as Error).name!=='ConditionalCheckFailedException')throw e;}
  }
  // IDs are hints only. Always re-read the durable pending record before seeding.
  if(direct){
   const ids=Array.isArray(event?.ids)?event.ids.slice(0,20):[];
   for(const id of new Set(ids)){
    if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))continue;
    const c=await store.get(id);
    if(ownerStep){
     const receipt=await get('OFFICE_OWNER:'+id),job=await get('AUTO:'+id);
     if(!c||c.id!==id||!job?.officeOwner||job.candidateId!==id||receipt?.candidateId!==id||
        receipt.jobVersion!==job.version||!(Date.parse(receipt.at)>=started-60000))continue;
     if(receipt.action==='RECHECK'){await officeRefresh(id,true);continue;}
     if(receipt.action==='ASSESS'&&job.state==='SALE_AUTO_ACTIVE'&&job.reason==='TRADE_ASSESSMENT'&&c.state==='PENDING'&&receipt.assessment?.key===job.trade?.key){jobs.set(job.id,{...job,nextAt:0} as AutomationJob);continue;}
     if(receipt.action==='DISPATCH'&&job.state==='SALE_AUTO_ACTIVE'&&(job.nextAt??0)<=started&&
        ['PENDING','DONE'].includes(c.state))jobs.set(job.id,job as AutomationJob);
    }else if(c?.state==='PENDING'&&c.source==='GMAIL'&&c.id===id)await seed(c);
   }
  }else{
   // Recover a dropped wake or busy lock without waiting for the backfill cursor.
   const latest=await db.send(new QueryCommand({TableName:table(),IndexName:'ByState',
    KeyConditionExpression:'#s=:s AND receivedAt>=:since',ExpressionAttributeNames:{'#s':'state'},
    ExpressionAttributeValues:{':s':'PENDING',':since':new Date(started-15*60000).toISOString()},ScanIndexForward:false,Limit:20}));
   for(const row of latest.Items??[])await seed(row);
  }
  // Read bounded cursor pages; never starve older notifications behind the first page.
  if(!direct)for(const state of ['PENDING','DONE','SALE_AUTO_ACTIVE','SALE_AUTO_ATTENTION']){
   const cursorKey='AUTOMATION_CURSOR:'+state,previous=await get(cursorKey);
   const page=await db.send(new QueryCommand({TableName:table(),IndexName:'ByState',KeyConditionExpression:'#s=:s',ExpressionAttributeNames:{'#s':'state'},ExpressionAttributeValues:{':s':state},Limit:20,ExclusiveStartKey:previous?.cursor as QueryCommandInput['ExclusiveStartKey']}));
   await db.send(new PutCommand({TableName:table(),Item:{id:cursorKey,...(page.LastEvaluatedKey?{cursor:page.LastEvaluatedKey}:{})}}));
   for(const row of page.Items??[]){
    if(state==='PENDING'||state==='DONE'){
     await seed(row);
    }else if(state==='SALE_AUTO_ACTIVE')jobs.set(row.id,row as AutomationJob);
    else {
     const c=await store.get(row.candidateId);
     if(c?.state==='DONE'&&c.completedBy===actor&&c.result?.remainingQuantity===0&&row.officeOwner&&row.assessment&&
        ['EC_RESULT_UNCONFIRMED','PostSaleError'].includes(row.reason)&&(row.baseMissingChecks??0)<3&&Date.parse(c.receivedAt)>started-86400000){
      const plan=(await db.send(new GetCommand({TableName:ECONVENI_WORKFLOW_TABLE,Key:{pk:'SALE_EC#'+c.id},ConsistentRead:true}))).Item as PostSalePlan|undefined;
      if(plan?.state==='REVIEW'&&plan.sourceId===c.result.sourceId&&plan.availableQuantity===0&&plan.soldChannel!=='BASE'&&
         plan.rows.some(r=>r.channel==='BASE'&&r.operation==='STOP'&&r.state==='VERIFY_REQUIRED')&&plan.rows.every(r=>r.state==='DONE'||r.channel==='BASE')){
       jobs.set(row.id,{...row,state:'SALE_AUTO_ACTIVE',nextAt:0,baseMissingChecks:(row.baseMissingChecks??0)+1} as AutomationJob);
       continue;
      }
     }
     if(c?.state==='DONE'&&c.completedAt&&(row.phase==='REVIEW'&&!row.saleAt||row.retryRequested))jobs.set(row.id,{...row,state:'SALE_AUTO_ACTIVE',nextAt:0} as AutomationJob);
     else if(c?.state==='DONE'&&c.result&&c.completedBy===actor&&row.phase==='EC'&&row.reason==='PostSaleError'&&(row.desktopReadback??0)<3&&row.officeOwner&&Date.parse(c.receivedAt)>Date.now()-86400000&&await hasVerifiedStockReceipt(c.id))jobs.set(row.id,{...row,state:'SALE_AUTO_ACTIVE',nextAt:0,desktopReadback:(row.desktopReadback??0)+1} as AutomationJob);
     else if(c?.state==='DONE'&&c.completedBy===actor&&c.result&&c.channel==='YAHOO'&&((row.phase==='REVIEW'&&row.reason==='EC_REVIEW_REQUIRED'&&!row.quantityRecheck)||(row.phase==='EC'&&row.reason==='PostSaleError'&&row.quantityRecheck&&!row.metadataRecheck))&&row.officeOwner&&row.assessment&&Date.parse(c.receivedAt)>Date.now()-86400000){
      const plan=(await db.send(new GetCommand({TableName:ECONVENI_WORKFLOW_TABLE,Key:{pk:'SALE_EC#'+c.id},ConsistentRead:true}))).Item as PostSalePlan|undefined;
      if(plan?.state==='ATTENTION'&&plan.sourceId===c.result.sourceId&&plan.availableQuantity&&plan.rows.some(r=>r.channel==='BASE'&&r.operation==='STOCK'&&r.state==='DONE'&&r.targetQuantity===plan.remaining&&r.beforeQuantity===plan.availableQuantity!+c.result!.soldQuantity&&plan.availableQuantity!>plan.remaining)&&plan.rows.some(r=>r.channel==='MERCARI_SHOPS'&&r.operation==='STOCK'&&r.state==='BLOCKED'))jobs.set(row.id,{...row,state:'SALE_AUTO_ACTIVE',nextAt:0,metadataRecheck:true,quantityRecheck:true} as AutomationJob);
     }
     else if(c?.state==='DONE'&&row.phase==='EC'&&row.reason==='PostSaleError'&&!row.desktopRecoveryVersion&&await pendingDesktopStockRecovery(c))jobs.set(row.id,{...row,state:'SALE_AUTO_ACTIVE',nextAt:0,desktopRecoveryVersion:1} as AutomationJob);
     else if(c?.state==='DONE'&&row.phase==='REVIEW'&&row.reason==='EC_REVIEW_REQUIRED'&&(c.recordedEc&&!row.recordedReadback||!c.recordedEc&&c.completedBy===actor&&c.result?.remainingQuantity===0&&Date.parse(c.receivedAt)>=Math.max(Date.parse(enabledAt),Date.now()-86400000)&&(row.recordedReadback??0)<12&&Date.now()-Date.parse(row.updatedAt)>=60000)){
      jobs.set(row.id,{...row,state:'SALE_AUTO_ACTIVE',nextAt:0,recordedReadback:(row.recordedReadback??0)+1} as AutomationJob);
     }
     else if(c&&recoverHeld(c,row as AutomationJob,config.enabledAt,Date.now())){
      jobs.set(row.id,{...row,state:'SALE_AUTO_ACTIVE',nextAt:0,recordedRecoveryVersion:1} as AutomationJob);
     }
     else if(c&&canReclassifyRecordedSale(c,row as AutomationJob,config.enabledAt)){
      // Only schedule the existing guard's metadata hold; no ID repair or sale retry.
      try{if(await recordedChannelSale(c))jobs.set(row.id,{...row,state:'SALE_AUTO_ACTIVE',nextAt:0,bindingRecoveryVersion:1} as AutomationJob);}
      catch(e){console.error('SALE_RECORDED_RECHECK_FAILED',{code:safeCode(e)});}
     }
     else if(c&&canRecoverMissingBinding(c,row as AutomationJob,config.enabledAt)){
      const ids=await exactListingInventoryIds(c.channel==='MERCARI'?'MERCARI_SHOPS':c.channel as 'BASE'|'YAHOO',c.externalListingId!);
      if(ids.length===1)jobs.set(row.id,{...row,state:'SALE_AUTO_ACTIVE',nextAt:0,bindingRecoveryVersion:1} as AutomationJob);
     }
    }
   }
  }
  for(const job of jobs.values()){
   if(job.officeOwner){const d=await get('OFFICE_OWNER:'+job.candidateId);if(d?.action==='HOLD'&&d.jobVersion===job.version&&Date.parse(d.at)>Date.now()-60000)continue;}
   if(Date.now()-started>140000)break;
   // Recheck kill switch before every candidate, not just at the start of a long invocation.
   if(!(await get('AUTOMATION_CONFIG'))?.enabled)break;
   await officeRefresh(job.candidateId,true);
   let version=job.version;
   const save=async(j:AutomationJob)=>{const next=randomUUID();await db.send(new PutCommand({TableName:table(),Item:{...j,version:next},ConditionExpression:'#v=:v',ExpressionAttributeNames:{'#v':'version'},ExpressionAttributeValues:{':v':version}}));version=next;j.version=next;};
   try{
    const manual=await get('EC_JOB:'+job.candidateId);
    if(manual?.state==='SALE_EC_ACTIVE')continue;
    let previous=await store.get(job.candidateId);
    if((job.desktopReadback||job.quantityRecheck)&&(!previous?.result||previous.state!=='DONE'||previous.completedBy!==actor))continue;
    // A previously booked order may enter EC only. Never call sell again on this path.
    const matched=previous&&recentRecorded(previous,config.enabledAt,Date.now())&&await recordedSale(previous);
    // A held order must never fall through to normal registration if its sale was edited or removed.
    if(job.recordedRecoveryVersion&&!previous?.result&&!matched){
     job.state='SALE_AUTO_ATTENTION';job.phase='REVIEW';job.reason='STOCK_CHANGED';await save(job);attention++;continue;
    }
    if(previous&&matched){
     job.recordedRecoveryVersion=previous.channel==='BASE'?2:1;
     const fresh=await freshBase(previous);
     if(!recentRecorded(fresh,config.enabledAt,Date.now())||!await attachRecorded(fresh,job,table())){
      job.state='SALE_AUTO_ATTENTION';job.phase='REVIEW';job.reason=previous.channel==='MERCARI'?MERCARI_RECORDED_SALE_REASON:CHANNEL_RECORDED_SALE_REASON;
      await save(job);await reportSaleAutomationFailure(job.candidateId,job.phase,job.reason);attention++;continue;
     }
     previous=await store.get(job.candidateId);
     if(!previous?.recordedEc||!previous.result)throw Error('EC_RESULT_UNCONFIRMED');
    }
    if(previous?.result){
     if(!await claimAutomationStock(db,table(),previous.result.sourceId,job.candidateId))continue;
     job.inventoryId=previous.result.sourceId;
    }
    if(job.recordedReadback){
     if((previous?.recordedEc||previous?.completedBy===actor)&&previous?.result&&job.inventoryId&&
       (await verifyRecordedStops(ec,job.candidateId,actor)).state==='COMPLETE'){
      job.state='SALE_AUTO_COMPLETE';job.phase='COMPLETE';job.completedAt=new Date().toISOString();delete job.reason;
      await save(job);await releaseAutomationStock(db,table(),job.inventoryId,job.candidateId);complete++;
     }else{job.state='SALE_AUTO_ATTENTION';job.phase='REVIEW';job.reason='EC_REVIEW_REQUIRED';await save(job);attention++;}
     continue;
    }
    let transferPage:((actor:string)=>Promise<InventoryTransaction>)|undefined;
    let pageWrites:InventoryTransaction=[],judgment:InventoryTransaction=[];
    const result=await runAutomaticSale(job,{now:Date.now,candidate:()=>store.get(job.candidateId),save,decide:async current=>{
     let c=await freshBase(current);
     if(await recordedSale(c))return {kind:'REVIEW',reason:c.channel==='MERCARI'?MERCARI_RECORDED_SALE_REASON:CHANNEL_RECORDED_SALE_REASON};
     if(c.channel==='YAHOO'&&Date.parse(c.yahooAuthenticatedWonAt??'')>=Date.parse(config.enabledAt))c=await completeYahooSaleFacts(c,db,table());
     let ids=c.channel!=='DIRECT'?await exactListingInventoryIds(c.channel==='MERCARI'?'MERCARI_SHOPS':c.channel,c.externalListingId??''):[];
     if(!ids.length&&c.source==='BASE_API'&&c.channel==='BASE'&&c.baseProductId&&c.externalListingId&&
        recentRecorded(c,config.enabledAt,Date.now())&&!c.warnings.length&&c.baseDispatchStatus==='ordered'){
      const owner=await baseOrderOwner(c.baseProductId);
      const item=owner?await getInventoryRaw(owner):null;
      // Never auto-sell from a newly resolved page edited after the order.
      if(owner&&item&&Date.parse(String(item.updatedAt))<Date.parse(c.receivedAt)&&
         await refreshBaseOrderLink(owner,c.baseProductId,c.externalListingId,c.name)){
       const resolved=await exactListingInventoryIds('BASE',c.externalListingId);
       if(resolved.length===1&&resolved[0]===owner)ids=resolved;
      }
     }
     transferPage=undefined;
     let allocatedVersion:unknown;
     if(ids.length>1||ids.length===1&&c.channel==='BASE'&&(await getInventoryRaw(ids[0]))?.saleEndDate){
      const allocation=await pageAllocation(c,ids);
      if(!allocation)return {kind:'REVIEW',reason:'NOT_UNIQUE'};
      ids=[String(allocation.item.id)];
      allocatedVersion=allocation.item.updatedAt;
      if('transfer' in allocation)transferPage=allocation.transfer;
     }
     if(c.yahooSaleEvidence?.source==='TRUSTED_NOTICE_LINKED_CLOSED_LISTING'){
      const proof=c.yahooSaleEvidence,item=ids.length===1?await getInventoryRaw(ids[0]):null;
      if(ids.length!==1||ids[0]!==proof.inventoryId||!item||item.updatedAt!==proof.inventoryVersion)return {kind:'REVIEW',reason:'STOCK_CHANGED'};
     }
     const selected=ids.length===1?(await getInventoryRaw(ids[0])??null):null;
     if(allocatedVersion&&selected?.updatedAt!==allocatedVersion)return {kind:'REVIEW',reason:'STOCK_CHANGED'};
     const policy=automaticSaleDecision(c,ids,selected,fees,config.enabledAt);
     if(!job.officeOwner||!selected||policy.kind==='REVIEW'&&policy.reason!=='SET_REVIEW'||policy.kind==='WAIT')return policy;
     const context=tradeContext(c,selected);
     job.trade=context;
     delete job.assessment;
     const key='OFFICE_OWNER:'+c.id;
     const d=await get(key);
     if(!d||d.candidateId!==c.id||d.action!=='ASSESS'||!d.device||!d.taskId||!d.revision||
        !(Date.parse(d.at)>Date.now()-300000)||!approvedTrade(context,d.assessment)){
      return {kind:'WAIT',reason:'TRADE_ASSESSMENT'};
     }
     job.assessment=d.assessment;
     judgment=[{ConditionCheck:{TableName:table(),Key:{id:key},ConditionExpression:'#r=:r AND #act=:act AND #at>:min',ExpressionAttributeNames:{'#r':'revision','#act':'action','#at':'at'},ExpressionAttributeValues:{':r':d.revision,':act':'ASSESS',':min':new Date(Date.now()-300000).toISOString()}}}];
     return automaticSaleDecision(c,ids,selected,fees,config.enabledAt,d.assessment);
    },identify:resolveMercariSale,prepare:async(c,request)=>{
     if(await recordedSale(c,true))return {status:'REVIEW',reason:c.channel==='MERCARI'?MERCARI_RECORDED_SALE_REASON:CHANNEL_RECORDED_SALE_REASON};
     if(!await claimAutomationStock(db,table(),request.inventoryId,c.id))return {status:'WAIT',reason:'PREVIOUS_SALE_PENDING'};
     job.inventoryId=request.inventoryId;await save(job);
     pageWrites=transferPage?await transferPage(actor):[];
     const channel=c.channel==='MERCARI'?'MERCARI_SHOPS':c.channel;
     if(channel==='DIRECT'||!pageWrites.length&&!await ensureAutomaticSaleBinding(request.inventoryId,channel,c.externalListingId??'',actor))return {status:'REVIEW',reason:'ECONVENI_BINDING_REQUIRED'};
     const inventory=await getInventoryRaw(request.inventoryId);
     if(!inventory||inventory.updatedAt!==request.expectedUpdatedAt)return {status:'REVIEW',reason:'STOCK_CHANGED'};
     if(c.channel==='MERCARI'){const verified=await verifyMercariSale(c,inventory);return {...verified,reason:verified.status==='DONE'?undefined:'MERCARI_DESKTOP_VERIFICATION'};}
     return {status:'DONE'};
    },sell:async(c,request)=>{if(await recordedSale(c,true))throw Error(c.channel==='MERCARI'?MERCARI_RECORDED_SALE_REASON:CHANNEL_RECORDED_SALE_REASON);return createSoldOutService({db,table:inventoryTable,...stock,yahooPayment:yahooPaymentPlan(c),saleCommit:(result,now)=>[...judgment,...pageWrites,...automationStockGuard(table(),request.inventoryId,c.id),...store.commit(c,actor,result,now)]})(request,actor);},review:id=>reviewPostSaleCore(ec,id,actor,{},job.assessment,!!job.desktopReadback,!!job.baseMissingChecks),execute:p=>executePostSaleCore(ec,p.candidateId,actor,p.token,true,config.yahooRelistTerms===true)});
    if(result.state==='SALE_AUTO_COMPLETE'&&result.inventoryId)await releaseAutomationStock(db,table(),result.inventoryId,result.candidateId);
    if(result.state==='SALE_AUTO_ATTENTION'&&result.reason)await reportSaleAutomationFailure(result.candidateId,result.phase,result.reason);
    await officeRefresh(result.candidateId,true);
    processed++;if(result.state==='SALE_AUTO_COMPLETE')complete++;if(result.state==='SALE_AUTO_ATTENTION')attention++;
   }catch(e){
    job.attempts++;job.reason=safeCode(e);job.updatedAt=new Date().toISOString();
    job.state=[MERCARI_RECORDED_SALE_REASON,CHANNEL_RECORDED_SALE_REASON].includes(job.reason)||job.attempts>=3?'SALE_AUTO_ATTENTION':'SALE_AUTO_ACTIVE';if([MERCARI_RECORDED_SALE_REASON,CHANNEL_RECORDED_SALE_REASON].includes(job.reason))job.phase='REVIEW';job.nextAt=Date.now()+60000;
    await save(job);await reportSaleAutomationFailure(job.candidateId,job.phase,job.reason);await officeRefresh(job.candidateId,true);attention++;
   }
  }
  await db.send(new PutCommand({TableName:table(),Item:{id:'AUTOMATION_STATUS',lastRunAt:new Date().toISOString(),processed,complete,attention,durationMs:Date.now()-started}}));
  return {processed,complete,attention};
 }finally{await db.send(new UpdateCommand({TableName:table(),Key:{id:'AUTOMATION_LOCK'},UpdateExpression:'SET expiresAt=:z',ConditionExpression:'ownerId=:o',ExpressionAttributeValues:{':z':0,':o':owner}}));}
}

async function hasVerifiedStockReceipt(candidateId:string){
 try{
  const p=(await db.send(new GetCommand({TableName:ECONVENI_WORKFLOW_TABLE,Key:{pk:'SALE_EC#'+candidateId},ConsistentRead:true}))).Item as PostSalePlan|undefined;
  const row=p?.rows.find(r=>r.channel==='MERCARI_SHOPS');
  if(!p||!['REVIEW','COMPLETE'].includes(p.state)||!p.stockSnapshot||p.actor!==actor||!row||row.channel!=='MERCARI_SHOPS'||!['READY','DONE'].includes(row.state)||row.operation!=='STOCK'||!row.targetQuantity||row.targetQuantity!==p.availableQuantity||p.rows.some(r=>r!==row&&r.state!=='DONE'))return false;
  return await postSaleMercariComplete({candidateId,inventoryId:p.sourceId,inventoryVersion:p.sourceVersion,externalId:row.externalId,title:String(p.title),targetQuantity:row.targetQuantity,stockSnapshot:p.stockSnapshot},true);
 }catch{return false;}
}
