import 'server-only';
import {createHash} from 'node:crypto';
import {GetCommand,PutCommand,BatchGetCommand,QueryCommand,TransactWriteCommand,UpdateCommand} from '@aws-sdk/lib-dynamodb';
import {AdminGetUserCommand,AdminListGroupsForUserCommand,CognitoIdentityProviderClient} from '@aws-sdk/client-cognito-identity-provider';
import {candidateConfig} from '@/lib/saleCandidates/store';
import {getInventoryRaw,inventoryTable} from '../inventory/categoryPersistence';
import {econveniDatabase as db,ECONVENI_WORKFLOW_TABLE as table,readEconveniCatalog,econveniStore} from './econveni/runtimeStore';
import {EconveniHttpSession} from './econveni/httpSession';
import {withEconveniAccount} from './econveni/accountWorkflow';
import {econveniCredentialStore} from './econveni/credentials';
import {readManualSync} from './econveni/manualSync';
import {activeWholesaleBindings} from './wholesaleModel';
import {manualLinkKey} from './econveni/manualSyncModel';
import {observeMarkdownYahoo,executeMarkdownYahoo,type MarkdownReserve} from './markdownYahoo';
import {observeMarkdownBase,executeMarkdownBase} from './markdownBase';
import {observeMarkdownMercari,executeMarkdownMercari} from './markdownMercari';
import {MARKDOWN_CHANNELS,planMarkdownRow,type MarkdownChannel,type MarkdownObservation,type MarkdownJob,type MarkdownQueueRequest,type MarkdownRow} from './markdown';
const queueTable=()=>process.env.SALE_CANDIDATES_TABLE||candidateConfig().tableName;
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export const markdownBindingFingerprint=hash;
export type MarkdownBinding={channel:MarkdownChannel;productId:string;listingId:string};
/** Confirmed refusal before this request can create a durable job. */
export class MarkdownRequestRejected extends Error{constructor(message='確認内容を再読み込みしてください。'){super(message);this.name='MarkdownRequestRejected';}}
type PriceCache={pk:string;binding:string;observations:Partial<Record<MarkdownChannel,MarkdownObservation>>;checkedAt:string;error?:string;errorChannel?:MarkdownChannel};
type ReadJob={id:string;state:'MARKDOWN_READ_ACTIVE';inventoryId:string;bindings:MarkdownBinding[];fingerprint:string;createdAt:string;receivedAt:string};
type SyncStep={before:Record<string,string>;after:Record<string,string>;stage:'prepared'|'sending'|'done';liveConfirmed?:boolean};
type StoredJob={id:string;state:'MARKDOWN_ACTIVE'|'MARKDOWN_DONE'|'MARKDOWN_ATTENTION';actor:string;fingerprint:string;revision:number;receivedAt:string;request:MarkdownQueueRequest;job:MarkdownJob;bindings:Record<string,MarkdownBinding[]>;observations:Record<string,Partial<Record<MarkdownChannel,MarkdownObservation>>>;econveni:Record<string,SyncStep>;legacyIds?:Record<string,string>};
const cacheKey=(id:string)=>({pk:'ECONVENI#MARKDOWN_PRICE#'+id});
const targetKey=(b:MarkdownBinding)=>({pk:'ECONVENI#NATIVE_TARGET#'+b.productId+'#'+b.channel});
const sharedTargetKey=(b:MarkdownBinding)=>({pk:'EC_MUTATION_TARGET#'+b.channel+'#'+b.listingId});
const observe=(c:MarkdownChannel,id:string,listing:string,reconcile?:{actor:string;price:number;fingerprint:string})=>c==='YAHOO'?observeMarkdownYahoo(id,listing):c==='BASE'?observeMarkdownBase(id,listing):observeMarkdownMercari(id,listing,reconcile);
const execute=(c:MarkdownChannel,b:MarkdownObservation,p:number,reserve:MarkdownReserve,actor:string,jobId:string)=>c==='YAHOO'?executeMarkdownYahoo(b,p,reserve,jobId):c==='BASE'?executeMarkdownBase(b,p,reserve):executeMarkdownMercari(b,p,reserve,actor);
export const markdownPriceReadError=(error:unknown,channel:MarkdownChannel)=>{
 const message=error instanceof Error?error.message:'';
 if(channel==='MERCARI_SHOPS'){
  if(['メルカリ接続期限を確認してください。','接続期限を確認してください。','MERCARI_SESSION_EXPIRED'].includes(message))return 'メルカリShopsのサーバー接続期限が切れています。設定で再認証してください。';
  if(message==='MERCARI_AUTH_REQUIRED')return 'メルカリShopsが認証を受け付けませんでした。設定で再認証してください。';
  if(message==='MERCARI_NOT_CONFIGURED')return 'メルカリShopsのサーバー接続が未設定です。設定で接続を確認してください。';
  if(message==='MERCARI_SHOP_MISMATCH')return 'メルカリShopsの認証先ショップが一致しません。対象ショップの接続を確認してください。';
  if(message==='MERCARI_SESSION_UNVERIFIED')return 'メルカリShopsの接続状態を検証できません。設定で接続を確認してください。';
 }
 if(channel==='YAHOO'&&message==='AUTH_REQUIRED')return 'ヤフオクのサーバー接続の再認証が必要です。';
 if(channel==='YAHOO'&&message==='NOT_CONFIGURED')return 'ヤフオクのサーバー接続が未設定です。';
 return safeError(error);
};
const safeError=(e:unknown)=>e instanceof Error&&/^[A-Za-z0-9_: -]{1,100}$/.test(e.message)?e.message:'販売先の情報を確認できません。';
export async function markdownBindingContext(){
 const [manual,flows]=await Promise.all([readManualSync(),readEconveniCatalog()]);
 const active=activeWholesaleBindings(manual,flows),bindings=new Map<string,MarkdownBinding[]>();
 for(const [id,binding]of active.bindings){const products=(manual.snapshot?.products??[]).filter(p=>binding.productIds.includes(p.productId));const selected:MarkdownBinding[]=[];let ambiguous=false;
  for(const channel of MARKDOWN_CHANNELS){const found=products.filter(p=>p.channels[channel].state==='ACTIVE');if(found.length>1||found.some(p=>!p.channels[channel].listingId)){ambiguous=true;break;}if(found.length===1&&found[0].channels[channel].listingId)selected.push({channel,productId:found[0].productId,listingId:found[0].channels[channel].listingId!});}bindings.set(id,ambiguous?[]:selected);
 }
 return {manual,flows,bindings,unlinked:active.unlinked};
}
export async function readMarkdownPriceCaches(ids:string[]){
 const result=new Map<string,PriceCache>();for(let i=0;i<ids.length;i+=100){const keys=ids.slice(i,i+100).map(cacheKey);if(!keys.length)continue;
  const r=await db.send(new BatchGetCommand({RequestItems:{[table]:{Keys:keys,ConsistentRead:true}}}));if(r.UnprocessedKeys?.[table]?.Keys?.length)throw Error('価格情報を取得し直してください。');for(const item of r.Responses?.[table]??[])result.set(String(item.pk).slice('ECONVENI#MARKDOWN_PRICE#'.length),item as PriceCache);
 }return result;
}
export async function readMarkdownBusyInventory(bindings:Map<string,MarkdownBinding[]>){
 const owners=new Map<string,string[]>();for(const [id,targets]of bindings)for(const b of targets)for(const key of [targetKey(b),sharedTargetKey(b)])owners.set(key.pk,[...owners.get(key.pk)??[],id]);
 const keys=[...owners.keys()].map(pk=>({pk})),busy=new Set<string>();for(let i=0;i<keys.length;i+=100){const r=await db.send(new BatchGetCommand({RequestItems:{[table]:{Keys:keys.slice(i,i+100),ConsistentRead:true}}}));if(r.UnprocessedKeys?.[table]?.Keys?.length)throw Error('処理状況を再読み込みしてください。');for(const item of r.Responses?.[table]??[])if(item.active)for(const id of owners.get(item.pk)??[])busy.add(id);}return busy;
}
export type MarkdownReadReceipt={kind:'queued'|'joined';requestedAt:string}|{kind:'blocked'};
export async function requestMarkdownPriceRead(id:string,bindings:MarkdownBinding[]):Promise<MarkdownReadReceipt>{
 if(!bindings.some(b=>b.channel==='YAHOO'))return {kind:'blocked'};
 const now=new Date().toISOString(),job:ReadJob={id:'markdown_read_'+id,state:'MARKDOWN_READ_ACTIVE',inventoryId:id,bindings,fingerprint:hash(bindings),createdAt:now,receivedAt:now};
 try{await db.send(new PutCommand({TableName:queueTable(),Item:job,ConditionExpression:'attribute_not_exists(id) OR (#s=:done AND inventoryId=:inventory)',ExpressionAttributeNames:{'#s':'state'},ExpressionAttributeValues:{':done':'MARKDOWN_READ_DONE',':inventory':id}}));return {kind:'queued',requestedAt:now};}
 catch(e){
  if((e as Error).name!=='ConditionalCheckFailedException')throw e;
  const existing=(await db.send(new GetCommand({TableName:queueTable(),Key:{id:job.id},ConsistentRead:true}))).Item;
  if(existing?.state!=='MARKDOWN_READ_ACTIVE'||existing.fingerprint!==job.fingerprint||existing.inventoryId!==id||typeof existing.createdAt!=='string'||!Number.isFinite(Date.parse(existing.createdAt)))return {kind:'blocked'};
  // Join the actual active generation, including the cache-written / done-marker race.
  // Repair only its missing index metadata; never overwrite a different read or price job.
  if(existing.receivedAt!==undefined)return typeof existing.receivedAt==='string'&&Number.isFinite(Date.parse(existing.receivedAt))?{kind:'joined',requestedAt:existing.createdAt}:{kind:'blocked'};
  try{await db.send(new UpdateCommand({TableName:queueTable(),Key:{id:job.id},UpdateExpression:'SET receivedAt=:received',ConditionExpression:'#s=:active AND fingerprint=:f AND inventoryId=:inventory AND createdAt=:created AND attribute_not_exists(receivedAt)',ExpressionAttributeNames:{'#s':'state'},ExpressionAttributeValues:{':received':existing.createdAt,':active':'MARKDOWN_READ_ACTIVE',':f':job.fingerprint,':inventory':id,':created':existing.createdAt}}));return {kind:'joined',requestedAt:existing.createdAt};}
  catch(error){if((error as Error).name!=='ConditionalCheckFailedException')throw error;return {kind:'blocked'};}
 }
}

async function getJob(id:string){return (await db.send(new GetCommand({TableName:queueTable(),Key:{id},ConsistentRead:true}))).Item as StoredJob|undefined;}
export async function markdownJobForActor(actor:string,id:string){const r=await getJob(id);return r?.actor===actor?r.job:null;}
export async function markdownJobsForActor(actor:string){
 const owner=(await db.send(new GetCommand({TableName:table,Key:{pk:'ECONVENI#MARKDOWN_OWNER#'+actor},ConsistentRead:true}))).Item;
 const ids=[...new Set((owner?.jobIds??[]) as string[])].slice(-50);return (await Promise.all(ids.map(id=>markdownJobForActor(actor,id)))).filter((v):v is MarkdownJob=>!!v).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
}
export async function enqueueMarkdown(actor:string,request:MarkdownQueueRequest,rows:MarkdownRow[]){
 if(!actor||request.termsAccepted!==true||!request.items.length||request.items.length>50)throw new MarkdownRequestRejected('確認内容と同意を確認してください。');
 const id='markdown_'+request.mutationId,fingerprint=hash(request),existing=await getJob(id);
 if(existing){if(existing.actor!==actor||existing.fingerprint!==fingerprint)throw new MarkdownRequestRejected('受付番号が別の操作に使用されています。');return existing.job;}
 const ctx=await markdownBindingContext();if(ctx.manual.snapshot?.version!==request.snapshotVersion)throw new MarkdownRequestRejected('同期情報が更新されました。再読み込みしてください。');
 const caches=await readMarkdownPriceCaches(request.items.map(i=>i.id));const plans:MarkdownJob['items']=[],observations:StoredJob['observations']={},bindings:StoredJob['bindings']={};
 for(const selected of request.items){const row=rows.find(r=>r.id===selected.id),cache=caches.get(selected.id),bound=ctx.bindings.get(selected.id)??[];
  const age=cache?Date.now()-Date.parse(cache.checkedAt):NaN;
  if(!row||row.updatedAt!==selected.expectedUpdatedAt||!cache||cache.error||cache.binding!==hash(bound)||Date.parse(cache.checkedAt)<Date.parse(selected.expectedUpdatedAt)||!Number.isFinite(age)||age<0||age>8*60000)throw new MarkdownRequestRejected('商品・出品状態・価格が変わりました。再読み込みしてください。');
  const plan=planMarkdownRow(row,selected.yahooPrice);if(!plan.valid)throw new MarkdownRequestRejected(plan.reason);
  plans.push({id:selected.id,name:row.name,channels:plan.channels.map(p=>({channel:p.channel,currentPrice:p.currentPrice,newPrice:row.channels[p.channel].active?p.newPrice:null,status:row.channels[p.channel].active?'queued':'skipped'}))});observations[selected.id]=cache.observations;bindings[selected.id]=bound;
 }
 const now=new Date().toISOString(),job:MarkdownJob={id,status:'queued',createdAt:now,updatedAt:now,items:plans};
 const record:StoredJob={id,state:'MARKDOWN_ACTIVE',actor,fingerprint,revision:0,receivedAt:now,request,job,observations,bindings,econveni:{}};
 try{await db.send(new TransactWriteCommand({TransactItems:[{Put:{TableName:queueTable(),Item:record,ConditionExpression:'attribute_not_exists(id)'}},{Update:{TableName:table,Key:{pk:'ECONVENI#MARKDOWN_OWNER#'+actor},UpdateExpression:'SET jobIds=list_append(if_not_exists(jobIds,:empty),:ids)',ExpressionAttributeValues:{':empty':[],':ids':[id]}}}]}));}
 catch{const saved=await getJob(id);if(saved?.actor===actor&&saved.fingerprint===fingerprint)return saved.job;throw Error('受付結果を確認できません。同じ受付番号で再確認してください。');}
 return job;
}
async function authorized(actor:string){const client=new CognitoIdentityProviderClient({region:process.env.AWS_REGION||'us-west-2'}),input={UserPoolId:process.env.USER_POOL_ID,Username:actor};const [u,g]=await Promise.all([client.send(new AdminGetUserCommand(input)),client.send(new AdminListGroupsForUserCommand(input))]);return u.Enabled===true&&!!g.Groups?.some(x=>['ADMIN','EDITOR'].includes(x.GroupName??''));}
async function persist(record:StoredJob){
 record.job.updatedAt=new Date().toISOString();const pending=record.job.items.flatMap(i=>i.channels).some(c=>c.status==='queued'||c.status==='running');const attention=record.job.items.flatMap(i=>i.channels).some(c=>c.status==='unknown'||c.status==='failed');
 record.job.status=pending?'running':attention?'attention':'complete';record.state=pending?'MARKDOWN_ACTIVE':attention?'MARKDOWN_ATTENTION':'MARKDOWN_DONE';
 await db.send(new PutCommand({TableName:queueTable(),Item:{...record,revision:record.revision+1},ConditionExpression:'revision=:r',ExpressionAttributeValues:{':r':record.revision}}));record.revision++;
}
async function verifyBeforeSend(record:StoredJob,id:string,b:MarkdownBinding){
 if(!await authorized(record.actor))throw Error('編集権限が無効です。');
 const item=await getInventoryRaw(id),selected=record.request.items.find(i=>i.id===id),ctx=await markdownBindingContext();
 if(!item||item.updatedAt!==selected?.expectedUpdatedAt||item.isDeleted||item.deletedAt||item.saleEndDate||!(Number(item.quantity)>0)||item.listingPartition==='MERGED'||hash(ctx.bindings.get(id)??[])!==hash(record.bindings[id])||ctx.manual.snapshot?.version!==record.request.snapshotVersion)throw Error('商品・出品の紐付けが変更されています。');
 const link=ctx.manual.links.find(l=>l.inventoryId===id&&l.productId===b.productId),flow=ctx.flows.find(f=>f.inventoryId===id&&f.save.productId===b.productId);
 if(flow&&[flow.save,...Object.values(flow.channels)].some(s=>s.state==='PENDING'||s.state==='VERIFY_REQUIRED'))throw Error('販売先の別の操作が未確定です。');
 const stock=(await db.send(new GetCommand({TableName:queueTable(),Key:{id:'AUTOMATION_STOCK_LOCK:'+id},ConsistentRead:true}))).Item;if(stock?.candidateId&&stock.candidateId!==record.id)throw Error('在庫を変更する処理が進行中です。');
 const page=await db.send(new QueryCommand({TableName:inventoryTable('ChannelListing'),IndexName:'channelListingsByInventoryId',KeyConditionExpression:'inventoryId=:id',ExpressionAttributeValues:{':id':id},Limit:100}));if(page.LastEvaluatedKey)throw Error('販売先の登録情報を確認してください。');const matching=(page.Items??[]).filter(r=>r.channel===b.channel);if(matching.length>1)throw Error('同じ販売先に複数の登録情報があります。');
 const legacy=matching[0]?(await db.send(new GetCommand({TableName:inventoryTable('ChannelListing'),Key:{id:matching[0].id},ConsistentRead:true}))).Item:undefined;
 if(legacy&&(legacy.status==='ERROR'||legacy.status==='PUBLISHING'&&legacy.lastError!==record.id||legacy.externalListingId&&legacy.externalListingId!==b.listingId))throw Error('販売先の別操作または出品番号を確認してください。');
 if(legacy){record.legacyIds??={};record.legacyIds[id+'#'+b.channel]=legacy.id;}
 return [{ConditionCheck:{TableName:inventoryTable('Inventory'),Key:{id},ConditionExpression:'updatedAt=:v',ExpressionAttributeValues:{':v':item.updatedAt}}},{Update:{TableName:queueTable(),Key:{id:'AUTOMATION_STOCK_LOCK:'+id},UpdateExpression:'SET candidateId=:job,saleStarted=:yes',ConditionExpression:'attribute_not_exists(candidateId) OR candidateId=:job',ExpressionAttributeValues:{':job':record.id,':yes':true}}},{ConditionCheck:{TableName:table,Key:{pk:'ECONVENI#OBSERVED_CATALOG'},ConditionExpression:'#v=:v',ExpressionAttributeNames:{'#v':'version'},ExpressionAttributeValues:{':v':record.request.snapshotVersion}}},...(link?[{ConditionCheck:{TableName:table,Key:{pk:manualLinkKey(link)},ConditionExpression:'revision=:r AND (attribute_not_exists(disabled) OR disabled=:no)',ExpressionAttributeValues:{':r':link.revision,':no':false}}}]:[]),...(flow?[{ConditionCheck:{TableName:table,Key:{pk:flow.pk},ConditionExpression:'revision=:r',ExpressionAttributeValues:{':r':flow.revision}}}]:[]),...(legacy?[{Update:{TableName:inventoryTable('ChannelListing'),Key:{id:legacy.id},UpdateExpression:'SET #s=:busy,lastError=:job,updatedAt=:now',ConditionExpression:'updatedAt=:v',ExpressionAttributeNames:{'#s':'status'},ExpressionAttributeValues:{':busy':'PUBLISHING',':job':record.id,':now':new Date().toISOString(),':v':legacy.updatedAt}}}]:[])];
}
async function eCon<T>(id:string,fn:(session:EconveniHttpSession,lease:ReturnType<typeof econveniStore>)=>Promise<T>){const session=new EconveniHttpSession(),lease=econveniStore(id);return withEconveniAccount(lease,session,()=>econveniCredentialStore.credentials(),()=>fn(session,lease));}
async function verifyRemoteBinding(session:EconveniHttpSession,id:string,b:MarkdownBinding){const remote=await session.readExternalProduct(b.productId);if(remote.productId!==b.productId||remote.inventoryMarker&&remote.inventoryMarker!==id||remote.channels[b.channel].listingId!==b.listingId||remote.channels[b.channel].state!=='ACTIVE')throw Error('eコンビニの商品・販売先の紐付けが変更されています。');}
async function prepareEconveniSync(id:string,b:MarkdownBinding,price:number):Promise<SyncStep>{
 return eCon(id,async session=>{await verifyRemoteBinding(session,id,b);const {values}=await session.saleProductFields(b.productId),keys=b.channel==='YAHOO'?['products_price','products_willprice']:b.channel==='BASE'?['base_price']:['mercariShops_price'];
  if(keys.some(k=>!/^\d+$/.test(values[k]??'')))throw Error('eコンビニの保存価格を確認できません。');
  return {before:Object.fromEntries(keys.map(k=>[k,values[k]])),after:Object.fromEntries(keys.map(k=>[k,String(price)])),stage:'prepared'};
 });
}
async function syncEconveniPrice(record:StoredJob,id:string,b:MarkdownBinding,step:SyncStep){
 return eCon(id,async(session,lease)=>{await verifyRemoteBinding(session,id,b);const read=async()=> (await session.saleProductFields(b.productId)).values;const matches=(fields:Record<string,string>,actual:Record<string,string>)=>Object.keys(fields).every(k=>fields[k]===actual[k]);
  const current=await read();if(matches(step.after,current)){step.stage='done';await persist(record);return true;}
  if(step.stage==='sending'||!matches(step.before,current))return false;
  const checks=await verifyBeforeSend(record,id,b);await verifyRemoteBinding(session,id,b);
  const previous=step.stage;step.stage='sending';
  try{await lease.commitMarkdownPrice(null,{pk:'ECONVENI#MARKDOWN_PRICE_SEND#'+record.id+'#'+id+'#'+b.channel,inventoryId:id,revision:0,updatedAt:'',jobId:record.id,before:step.before,after:step.after},[
   {Put:{TableName:queueTable(),Item:{...record,revision:record.revision+1},ConditionExpression:'revision=:r',ExpressionAttributeValues:{':r':record.revision}}},...checks,
   ...[targetKey(b),sharedTargetKey(b)].map(key=>({ConditionCheck:{TableName:table,Key:key,ConditionExpression:'jobId=:j AND active=:yes',ExpressionAttributeValues:{':j':record.id,':yes':true}}}))
  ],true);record.revision++;}catch(e){step.stage=previous;throw e;}
  try{await session.updatePriceFields(b.productId,step.before,step.after);}catch{/* Readback only. Durable sending prohibits another write. */}
  if(matches(step.after,await read())){step.stage='done';await persist(record);return true;}return false;
 });
}
async function processRecord(record:StoredJob,deadline:number){
 for(const row of record.job.items)for(const result of row.channels){if(Date.now()>deadline)return;if(!['queued','running'].includes(result.status))continue;
  const b=record.bindings[row.id].find(v=>v.channel===result.channel),before=record.observations[row.id][result.channel];if(!b||!before||result.newPrice===null){result.status='failed';result.message='確認した出品情報がありません。';await persist(record);continue;}
  const syncKey=row.id+'#'+result.channel;record.econveni??={};
  if(result.status==='running'){
   try{const after=await observe(result.channel,row.id,b.listingId,{actor:record.actor,price:result.newPrice,fingerprint:before.fingerprint});result.status=after.price===result.newPrice&&after.fingerprint===before.fingerprint?'succeeded':'unknown';}catch{result.status='unknown';}result.message=result.status==='unknown'?'前回の送信結果を確定できません。再送せず販売先を確認してください。':undefined;
  }else{
   try{const sync=await prepareEconveniSync(row.id,b,result.newPrice);record.econveni[syncKey]=sync;const outcome=await execute(result.channel,before,result.newPrice,async reserveWith=>{
    const checks=await verifyBeforeSend(record,row.id,b);result.status='running';record.job.updatedAt=new Date().toISOString();
    const writes=[{Put:{TableName:queueTable(),Item:{...record,revision:record.revision+1},ConditionExpression:'revision=:r',ExpressionAttributeValues:{':r':record.revision}}},...([targetKey(b),sharedTargetKey(b)].map(key=>({Put:{TableName:table,Item:{...key,jobId:record.id,active:true},ConditionExpression:'attribute_not_exists(active) OR active=:no',ExpressionAttributeValues:{':no':false}}}))),...checks];
    if(reserveWith)await reserveWith(writes);else await db.send(new TransactWriteCommand({TransactItems:writes}));record.revision++;
   },record.actor,record.id);result.status=outcome.status;result.message=outcome.message;}catch(e){if(['WAIT_INTERVAL','BUSY'].includes((e as {code?:string}).code??'')){result.status='queued';result.message='販売先の送信間隔または別操作の終了を待っています。';await persist(record);return;}result.status=(result.status as string)==='running'?'unknown':'failed';result.message=safeError(e);}
  }
  if(result.status==='succeeded'){
   const step=record.econveni[syncKey];if(!step){result.status='unknown';result.message='eコンビニ価格の送信記録がありません。';}
   else{step.liveConfirmed=true;result.status='running';await persist(record);try{const complete=await syncEconveniPrice(record,row.id,b,step);result.status=complete?'succeeded':'unknown';}catch(e){if((e as {code?:string}).code==='WAIT_INTERVAL'){result.status='running';result.message='eコンビニの送信間隔を空けて保存価格を同期しています。';await persist(record);return;}result.status='unknown';}if(result.status==='unknown')result.message='販売先の価格は反映を確認しましたが、eコンビニ保存価格は未確定です。再送せず確認してください。';}
  }
  if(result.status==='succeeded'||record.econveni[syncKey]?.liveConfirmed){
   // Invalidate cached prices; the next view must observe the external result.
   await db.send(new UpdateCommand({TableName:table,Key:cacheKey(row.id),UpdateExpression:'SET checkedAt=:old',ExpressionAttributeValues:{':old':'1970-01-01T00:00:00.000Z'}}));
  }
  if(result.status!=='unknown')for(const key of [targetKey(b),sharedTargetKey(b)])try{await db.send(new PutCommand({TableName:table,Item:{...key,jobId:record.id,active:false},ConditionExpression:'jobId=:id',ExpressionAttributeValues:{':id':record.id}}));}catch(e){if((e as Error).name!=='ConditionalCheckFailedException')throw e;}
  const legacyId=record.legacyIds?.[syncKey];if(legacyId&&result.status==='succeeded')await db.send(new UpdateCommand({TableName:inventoryTable('ChannelListing'),Key:{id:legacyId},UpdateExpression:'SET #s=:active,currentPrice=:price,lastPriceChangeAt=:now,lastError=:empty,updatedAt=:now',ConditionExpression:'#s=:busy AND lastError=:job',ExpressionAttributeNames:{'#s':'status'},ExpressionAttributeValues:{':active':'ACTIVE',':price':result.newPrice,':now':new Date().toISOString(),':empty':null,':busy':'PUBLISHING',':job':record.id}}));
  await persist(record);
  if(row.channels.every(c=>!['queued','running','unknown'].includes(c.status)))try{await db.send(new UpdateCommand({TableName:queueTable(),Key:{id:'AUTOMATION_STOCK_LOCK:'+row.id},UpdateExpression:'REMOVE candidateId',ConditionExpression:'candidateId=:id',ExpressionAttributeValues:{':id':record.id}}));}catch(e){if((e as Error).name!=='ConditionalCheckFailedException')throw e;}
 }
}
export async function processMarkdownQueue(deadline=Date.now()+35000){
 let processed=0;
 const jobs=await db.send(new QueryCommand({TableName:queueTable(),IndexName:'ByState',KeyConditionExpression:'#s=:s',ExpressionAttributeNames:{'#s':'state'},ExpressionAttributeValues:{':s':'MARKDOWN_ACTIVE'},Limit:20}));
 for(const indexed of jobs.Items??[]){if(Date.now()>deadline)break;const record=await getJob(indexed.id);if(record?.state==='MARKDOWN_ACTIVE'){await processRecord(record,deadline);processed++;}}
 if(Date.now()>deadline)return processed;
 const cursor=(await db.send(new GetCommand({TableName:queueTable(),Key:{id:'MARKDOWN_READ_CURSOR'},ConsistentRead:true}))).Item;
 const readers=await db.send(new QueryCommand({TableName:queueTable(),IndexName:'ByState',KeyConditionExpression:'#s=:s',ExpressionAttributeNames:{'#s':'state'},ExpressionAttributeValues:{':s':'MARKDOWN_READ_ACTIVE'},Limit:30,ExclusiveStartKey:cursor?.cursor}));
 const ctx=await markdownBindingContext();
 for(let offset=0;offset<(readers.Items?.length??0)&&Date.now()<deadline;offset++)await Promise.all((readers.Items??[]).slice(offset,offset+1).map(async indexed=>{
  const reader=(await db.send(new GetCommand({TableName:queueTable(),Key:{id:indexed.id},ConsistentRead:true}))).Item as ReadJob|undefined;if(!reader||reader.state!=='MARKDOWN_READ_ACTIVE')return;
  const observations:PriceCache['observations']={};let error:string|undefined,channel:MarkdownChannel='YAHOO';
  try{if(hash(ctx.bindings.get(reader.inventoryId)??[])!==reader.fingerprint)throw Error('紐付けが更新されました。');for(const b of reader.bindings){channel=b.channel;observations[channel]=await observe(channel,reader.inventoryId,b.listingId);}}catch(e){error=markdownPriceReadError(e,channel);}
  await db.send(new PutCommand({TableName:table,Item:{...cacheKey(reader.inventoryId),binding:reader.fingerprint,observations,checkedAt:new Date().toISOString(),error,...(error?{errorChannel:channel}:{})}}));
  await db.send(new UpdateCommand({TableName:queueTable(),Key:{id:reader.id},UpdateExpression:'SET #s=:done',ConditionExpression:'#s=:active AND fingerprint=:f',ExpressionAttributeNames:{'#s':'state'},ExpressionAttributeValues:{':done':'MARKDOWN_READ_DONE',':active':'MARKDOWN_READ_ACTIVE',':f':reader.fingerprint}}));processed++;
 }));await db.send(new PutCommand({TableName:queueTable(),Item:{id:'MARKDOWN_READ_CURSOR',...(readers.LastEvaluatedKey?{cursor:readers.LastEvaluatedKey}:{})}}));return processed;
}
