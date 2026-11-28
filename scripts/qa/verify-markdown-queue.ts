import assert from 'node:assert/strict';import {test} from 'node:test';import vm from 'node:vm';import {build} from 'esbuild';import * as crypto from 'node:crypto';
import {GetCommand,PutCommand,BatchGetCommand,QueryCommand,TransactWriteCommand,UpdateCommand} from '@aws-sdk/lib-dynamodb';
import {AdminGetUserCommand,AdminListGroupsForUserCommand} from '@aws-sdk/client-cognito-identity-provider';
import * as model from '../../lib/listing/markdown';
const id='inventory-123',version='2026-11-28T00:00:00Z',snapshotVersion='snapshot-version';
let compiled:string;
async function fixture(mode='success'){
 const rows=new Map<string,any>();const state={mode,sends:0,roles:['ADMIN'],price:10000,econveniWrites:0,intervalWait:mode==='interval',remoteListing:'l1253936497',econveni:{products_price:'10000',products_willprice:'10000'}};
 const key=(t:string,k:any)=>t+'/'+(k.pk??k.id);const now=()=>new Date().toISOString();
 const observation=()=>({inventoryId:id,channel:'YAHOO',listingId:'l1253936497',price:state.price,title:'椅子',quantity:1,active:true,fingerprint:'source',checkedAt:now()});
 const binding=[{channel:'YAHOO',productId:'123',listingId:'l1253936497'}];
 const snapshot={version:snapshotVersion,checkedAt:now(),products:[{productId:'123',channels:{YAHOO:{state:'ACTIVE',listingId:'l1253936497'},BASE:{state:'INACTIVE',listingId:null},MERCARI_SHOPS:{state:'INACTIVE',listingId:null}}}]};
 rows.set('Inventory/'+id,{id,name:'椅子',quantity:1,updatedAt:version});rows.set('EC/ECONVENI#OBSERVED_CATALOG',snapshot);
 rows.set('EC/ECONVENI#MANUAL_LINK#'+id,{revision:1,inventoryId:id,productId:'123'});
 const check=(op:any)=>{const item=op.Item??op.Key,current=rows.get(key(op.TableName,item)),e=op.ConditionExpression??'',v=op.ExpressionAttributeValues??{};
  if(e==='attribute_not_exists(id)'&&current)throw Error('CONFLICT');
  if(e==='revision=:r'&&current?.revision!==v[':r'])throw Error('CONFLICT');
  if(e==='updatedAt=:v'&&current?.updatedAt!==v[':v'])throw Error('CONFLICT');
  if(e==='attribute_not_exists(active) OR active=:no'&&current?.active)throw Error('TARGET_BUSY');
  if(e==='attribute_not_exists(candidateId) OR candidateId=:job'&&current?.candidateId&&current.candidateId!==v[':job'])throw Error('STOCK_BUSY');
 };
 const apply=(op:any)=>{const item=op.Item??op.Key,k=key(op.TableName,item),cur=rows.get(k)??op.Key,v=op.ExpressionAttributeValues??{};
  if(op.Item){rows.set(k,structuredClone(op.Item));return;}
  if(op.UpdateExpression?.startsWith('SET jobIds'))rows.set(k,{...cur,jobIds:[...cur.jobIds??[],...v[':ids']]});
  else if(op.UpdateExpression?.startsWith('SET candidateId'))rows.set(k,{...cur,candidateId:v[':job'],saleStarted:true});
  else if(op.UpdateExpression==='REMOVE candidateId'){const copy={...cur};delete copy.candidateId;rows.set(k,copy);}
  else if(op.UpdateExpression==='SET checkedAt=:old')rows.set(k,{...cur,checkedAt:v[':old']});
 };
 const db={send:async(c:any)=>{const p=c.input;
  if(c instanceof GetCommand)return {Item:structuredClone(rows.get(key(p.TableName,p.Key)))};
  if(c instanceof BatchGetCommand)return {Responses:Object.fromEntries(Object.entries(p.RequestItems).map(([t,r]:[string,any])=>[t,r.Keys.map((k:any)=>structuredClone(rows.get(key(t,k)))).filter(Boolean)]))};
  if(c instanceof QueryCommand)return {Items:[...rows.entries()].filter(([k,r])=>k.startsWith(p.TableName+'/')&&r.state===p.ExpressionAttributeValues[':s']).slice(0,p.Limit).map(([,r])=>structuredClone(r))};
  if(c instanceof TransactWriteCommand){for(const i of p.TransactItems)check(i.Put??i.Update??i.ConditionCheck);for(const i of p.TransactItems){if(i.Put)apply(i.Put);if(i.Update)apply(i.Update);}return {};}
  check(p);apply(p);return {};
 }};
 class Cognito{async send(c:any){return c instanceof AdminGetUserCommand?{Enabled:true}:{Groups:state.roles.map(GroupName=>({GroupName}))};}}
 class Session{async readExternalProduct(){return {productId:'123',inventoryMarker:id,channels:{YAHOO:{listingId:state.remoteListing,state:'ACTIVE'}}};}async saleProductFields(){return {values:{...state.econveni}};}async updatePriceFields(_id:string,before:any,after:any){assert.equal(JSON.stringify(state.econveni),JSON.stringify(before));state.econveniWrites++;state.econveni={...state.econveni,...after};if(state.mode==='econveni-lost')throw Error('lost response');}}
 const execute=async(_before:any,newPrice:number,reserve:()=>Promise<void>)=>{
  if(state.mode==='preflightfail')return {status:'failed',message:'changed'};
  try{await reserve();}catch{return {status:'failed',message:'guard'};}
  const durable=rows.get('Q/markdown_mutation-123');assert.equal(durable.job.items[0].channels[0].status,'running');
  assert.equal(rows.get('EC/EC_MUTATION_TARGET#YAHOO#l1253936497').active,true);assert.equal(rows.get('Q/AUTOMATION_STOCK_LOCK:'+id).candidateId,'markdown_mutation-123');
  state.sends++;if(state.mode==='unknown')return {status:'unknown',message:'lost'};state.price=newPrice;if(state.mode==='econveni-conflict')state.econveni.products_price='7777';return {status:'succeeded'};
 };
 const mods:any={'server-only':{},'node:crypto':crypto,'@aws-sdk/lib-dynamodb':{GetCommand,PutCommand,BatchGetCommand,QueryCommand,TransactWriteCommand,UpdateCommand},'@aws-sdk/client-cognito-identity-provider':{AdminGetUserCommand,AdminListGroupsForUserCommand,CognitoIdentityProviderClient:Cognito},'@aws-sdk/client-lambda':{LambdaClient:class{},InvokeCommand:class{}},'../../amplify_outputs.json':{custom:{}},'../saleCandidates/store':{candidateConfig:()=>({tableName:'Q'})},'../inventory/categoryPersistence':{getInventoryRaw:async()=>structuredClone(rows.get('Inventory/'+id)),inventoryTable:(t:string)=>t},'./econveni/runtimeStore':{econveniDatabase:db,ECONVENI_WORKFLOW_TABLE:'EC',readEconveniCatalog:async()=>[],econveniStore:()=>({commitMarkdownPrice:async(_previous:any,next:any,checks:any[],reserve:boolean)=>{assert.equal(reserve,true);if(state.intervalWait){state.intervalWait=false;throw Object.assign(Error('WAIT_INTERVAL'),{code:'WAIT_INTERVAL'});}await db.send(new TransactWriteCommand({TransactItems:[{Put:{TableName:'EC',Item:next}},...checks]}));return next;}})},'./econveni/httpSession':{EconveniHttpSession:Session},'./econveni/accountWorkflow':{withEconveniAccount:async(_a:any,_b:any,_c:any,fn:any)=>fn()},'./econveni/credentials':{econveniCredentialStore:{credentials:async()=>({})}},'./econveni/manualSync':{readManualSync:async()=>({snapshot,links:[{inventoryId:id,productId:'123',revision:1}]})},'./wholesaleModel':{activeWholesaleBindings:()=>({bindings:new Map([[id,{productIds:['123']}]])})},'./econveni/manualSyncModel':{manualLinkKey:()=> 'ECONVENI#MANUAL_LINK#'+id},'./markdownYahoo':{observeMarkdownYahoo:async()=>observation(),executeMarkdownYahoo:execute},'./markdownBase':{},'./markdownMercari':{},'./markdown':model};
 if(!compiled){const r=await build({entryPoints:['lib/listing/markdownQueue.ts'],bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'ports',setup(b){b.onResolve({filter:/.*/},a=>a.kind==='entry-point'?undefined:{path:a.path,external:true});}}]});compiled=r.outputFiles[0].text;}
 const module={exports:{}};vm.runInNewContext(compiled,{module,exports:module.exports,require:(k:string)=>{assert.ok(k in mods,k);return mods[k];},console,Date,Map,Set,Buffer,process:{env:{}},AbortSignal});const api=module.exports as any;
 rows.set('EC/ECONVENI#MARKDOWN_PRICE#'+id,{pk:'ECONVENI#MARKDOWN_PRICE#'+id,binding:api.markdownBindingFingerprint(binding),observations:{YAHOO:observation()},checkedAt:now()});
 const row:any={id,name:'椅子',updatedAt:version,eligible:true,channels:{YAHOO:{active:true,listingId:'l1253936497',currentPrice:10000},BASE:{active:false,listingId:null,currentPrice:null},MERCARI_SHOPS:{active:false,listingId:null,currentPrice:null}}};
 const request={mutationId:'mutation-123',snapshotVersion,termsAccepted:true,items:[{id,expectedUpdatedAt:version,yahooPrice:8000}]};
 return {api,rows,state,row,request};
}
test('durable receipt and shared locks precede one external send; live and e-conveni readback finish together',async()=>{const f=await fixture();const job=await f.api.enqueueMarkdown('owner',f.request,[f.row]);assert.equal(job.status,'queued');await f.api.processMarkdownQueue();assert.equal(f.state.sends,1);assert.equal(f.state.price,8000);assert.equal(f.state.econveni.products_price,'8000');assert.equal((await f.api.markdownJobForActor('owner',job.id)).status,'complete');assert.equal(await f.api.markdownJobForActor('other',job.id),null);assert.equal(f.rows.get('EC/EC_MUTATION_TARGET#YAHOO#l1253936497').active,false);});
test('unknown outcomes keep locks and never resend on later worker runs or duplicate acceptance',async()=>{const f=await fixture('unknown');const job=await f.api.enqueueMarkdown('owner',f.request,[f.row]);await f.api.processMarkdownQueue();await f.api.processMarkdownQueue();assert.equal(f.state.sends,1);assert.equal((await f.api.enqueueMarkdown('owner',f.request,[f.row])).id,job.id);assert.equal((await f.api.markdownJobForActor('owner',job.id)).status,'attention');assert.equal(f.rows.get('EC/EC_MUTATION_TARGET#YAHOO#l1253936497').active,true);assert.equal(f.state.econveni.products_price,'10000');});
test('revoked role and unrelated Admins group prevent external writes',async()=>{for(const roles of [[],['Admins']]){const f=await fixture();f.state.roles=roles;await f.api.enqueueMarkdown('owner',f.request,[f.row]);await f.api.processMarkdownQueue();assert.equal(f.state.sends,0);}});
test('idempotency mismatch and stale inventory version fail before remote write',async()=>{const f=await fixture();await f.api.enqueueMarkdown('owner',f.request,[f.row]);await assert.rejects(f.api.enqueueMarkdown('owner',{...f.request,items:[{...f.request.items[0],yahooPrice:7000}]},[f.row]));f.rows.get('Inventory/'+id).updatedAt='changed';await f.api.processMarkdownQueue();assert.equal(f.state.sends,0);});
test('concurrent stock operation and fresh e-conveni relink both prevent live sends',async()=>{for(const reason of ['stock','binding']){const f=await fixture();await f.api.enqueueMarkdown('owner',f.request,[f.row]);if(reason==='stock')f.rows.set('Q/AUTOMATION_STOCK_LOCK:'+id,{candidateId:'other',saleStarted:true});else f.state.remoteListing='l1253936498';await f.api.processMarkdownQueue();assert.equal(f.state.sends,0);assert.equal(f.state.econveniWrites,0);}});
test('lost e-conveni acknowledgement is resolved by price readback without a second write',async()=>{const f=await fixture('econveni-lost');const job=await f.api.enqueueMarkdown('owner',f.request,[f.row]);await f.api.processMarkdownQueue();await f.api.processMarkdownQueue();assert.equal(f.state.sends,1);assert.equal(f.state.econveniWrites,1);assert.equal((await f.api.markdownJobForActor('owner',job.id)).status,'complete');});
test('e-conveni conflict after a confirmed live change remains partial and retains target lock',async()=>{const f=await fixture('econveni-conflict');const job=await f.api.enqueueMarkdown('owner',f.request,[f.row]);await f.api.processMarkdownQueue();assert.equal(f.state.sends,1);assert.equal(f.state.econveniWrites,0);assert.equal((await f.api.markdownJobForActor('owner',job.id)).status,'attention');assert.equal(f.rows.get('EC/EC_MUTATION_TARGET#YAHOO#l1253936497').active,true);});
test('e-conveni command interval defers only its price sync and never repeats the confirmed live update',async()=>{const f=await fixture('interval');const job=await f.api.enqueueMarkdown('owner',f.request,[f.row]);await f.api.processMarkdownQueue();assert.equal((await f.api.markdownJobForActor('owner',job.id)).status,'running');assert.equal(f.state.sends,1);assert.equal(f.state.econveniWrites,0);await f.api.processMarkdownQueue();assert.equal(f.state.sends,1);assert.equal(f.state.econveniWrites,1);assert.equal((await f.api.markdownJobForActor('owner',job.id)).status,'complete');});


