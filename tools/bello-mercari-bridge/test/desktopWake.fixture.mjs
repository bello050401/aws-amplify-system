import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {spawn} from 'node:child_process';
import {GetCommand,PutCommand,ScanCommand,TransactWriteCommand} from '@aws-sdk/lib-dynamodb';
import {App,Stack} from 'aws-cdk-lib';
import {Template} from 'aws-cdk-lib/assertions';
import {Role,ServicePrincipal} from 'aws-cdk-lib/aws-iam';
import {GraphqlApi,Definition,AuthorizationType} from 'aws-cdk-lib/aws-appsync';
import {a} from '@aws-amplify/backend';
import {parse} from 'graphql';
import {newDesktopJob,desktopSnapshot} from '../../../lib/saleCandidates/desktopJobModel.ts';
import {receiptWake,parseDesktopWake,validateDesktopWake} from '../../../lib/saleCandidates/desktopWake.ts';
import {createDesktopWakeStore,desktopWakeWrites,wakePk,WAKE_DIRECTORY,MAX_PENDING_WAKES} from '../../../lib/saleCandidates/desktopWakeStore.ts';
import {createDesktopJobStore} from '../../../lib/saleCandidates/desktopJobStore.ts';
import {createDesktopWakePublisher} from '../../../lib/saleCandidates/desktopWakePublisher.ts';
import {probeDesktopWake} from '../../../lib/saleCandidates/desktopWakeProbe.ts';
import {MANUAL_EXCLUDED_ORDERS} from '../../../lib/saleCandidates/desktopPreflight.mjs';
import {desktopWakeResolverCode,withDesktopWakeSchema,configureDesktopWakeApi} from '../../../amplify/desktop-wake-api.ts';
import {createDesktopWakeReceiver,connectDesktopWake} from '../src/desktopWakeReceiver.mjs';
import {openDesktopDelivery as openDelivery} from '../src/desktopWakeDelivery.mjs';
const openDesktopDelivery=dir=>openDelivery(dir,dir);
import {desktopWakeWorker,DESKTOP_CODEX} from '../src/desktopWakeWorker.mjs';
import {createIamDesktopTransport} from '../src/desktopWakeTransport.mjs';
const start=Date.parse('2026-12-10T00:00:00Z'),hour=3600000;
const request={purpose:'IDENTIFY_SALE',candidateId:'a'.repeat(64),inventoryId:'UNRESOLVED',inventoryVersion:'UNRESOLVED',externalId:'ORDER:order-new',title:'fixture chair',imageKeys:[],orderId:'order-new',orderLineId:'',orderUrl:'https://mercari-shops.com/seller/shops/shop/orders/new',shopId:'shop',soldQuantity:1,unitPrice:100};
const candidate={id:request.candidateId,state:'PENDING',channel:'MERCARI',source:'GMAIL',senderAuthenticated:true,name:request.title,quantity:1,unitPrice:100,orderId:request.orderId,mercariOrderUrl:request.orderUrl,mercariShopId:request.shopId};
const fresh=()=>newDesktopJob(request,start);
function directory(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bello-desktop-wake-fixture-'));t.after(()=>{const resolved=path.resolve(dir);assert(resolved.startsWith(path.resolve(os.tmpdir())+path.sep+'bello-desktop-wake-fixture-'));fs.rmSync(resolved,{recursive:true,force:true});});return dir;}
function harness(t,{job=fresh(),c=structuredClone(candidate),dispatch,receiverOptions={}}={}){
 let h; t.after(async()=>{await h.receiver.close();h.delivery.close();});
 const delivery=openDesktopDelivery(directory(t));let calls=0,clock=start;const deferred=[];
 h={job,c,delivery,deferred,get calls(){return calls;},set now(value){clock=value;}};
 h.receiver=createDesktopWakeReceiver({delivery,now:()=>clock,readExact:async()=>({job:h.job,candidate:h.c}),defer:(fn,ms)=>{deferred.push({fn,ms});return undefined;},dispatch:async scope=>{calls++;return dispatch?dispatch(scope,h):{ok:false};},...receiverOptions});
 return h;
}

test('new receipt immediately eligible; event has only IDs, snapshot, window and wake key',()=>{
 const j=fresh(),before=structuredClone(j),e=receiptWake(j,start);
 assert.equal(e.windowStart,start);assert.equal(e.windowEnd,start+60000);
 assert.deepEqual(Object.keys(e).sort(),['candidateId','jobId','snapshot','wakeKey','windowEnd','windowStart']);
 assert.deepEqual(j,before);assert.deepEqual(validateDesktopWake(e,j,candidate,start),{status:'READY',mode:'NORMAL_UI'});
 // GraphQL may reorder selected fields.
 assert.equal(validateDesktopWake(Object.fromEntries(Object.entries(e).reverse()),j,candidate,start).status,'READY');
});
test('altered, malformed and exact-scope mismatch events cannot dispatch',async t=>{
 const h=harness(t),e=receiptWake(h.job,start);
 await assert.rejects(h.receiver.receive({...e,title:'forbidden'}),/WAKE_INVALID/);
 for(const patch of [{jobId:'b'.repeat(64)},{candidateId:'b'.repeat(64)},{snapshot:'b'.repeat(64)},{wakeKey:'b'.repeat(64)},{windowEnd:e.windowEnd+1},{windowStart:e.windowStart+1}])assert.notEqual((await h.receiver.receive({...e,...patch})).status,'COMPLETE');
 assert.equal(h.calls,0);
 h.c={...candidate,orderId:'wrong'};assert.equal((await h.receiver.receive(e)).status,'EXCLUDED');
 h.c={...candidate,senderAuthenticated:false};assert.equal((await h.receiver.receive(e)).status,'EXCLUDED');
 h.c=candidate;h.job={...h.job,title:'tampered receipt'};assert.equal((await h.receiver.receive(e)).status,'EXCLUDED');assert.equal(h.calls,0);
});
test('manual, cancelled, removed, completed and attention work is excluded',async t=>{
 const h=harness(t),j=fresh(),e=receiptWake(j,start);
 for(const state of ['DONE','DELETED','ARCHIVED','CANCELLED']){h.c={...candidate,state};assert.equal((await h.receiver.receive(e)).status,'EXCLUDED');}
 h.c=candidate;for(const state of ['COMPLETE','ATTENTION']){h.job={...j,state};assert.equal((await h.receiver.receive(e)).status,'EXCLUDED');}
 for(const orderId of MANUAL_EXCLUDED_ORDERS){h.c={...candidate,orderId};h.job={...j,orderId};assert.notEqual((await h.receiver.receive(e)).status,'READY');}
 h.c={...candidate,source:'DIRECT'};h.job=j;assert.equal((await h.receiver.receive(e)).status,'EXCLUDED');assert.equal(h.calls,0);
});
test('one-minute retry windows, lastIssue dedup and 24-hour deadline stay unchanged',()=>{
 const j={...fresh(),lastIssue:{code:'AUTH_REQUIRED',actor:'fixture',at:new Date(start+1000).toISOString()}};
 assert.equal(receiptWake(j,start+59999),null);
 const due=receiptWake(j,start+60000);assert(due);assert.deepEqual(due,receiptWake(j,start+119999));
 assert.notEqual(due.wakeKey,receiptWake({...j,lastIssue:{...j.lastIssue,code:'IMAGE_CHANGED'}},start+119999).wakeKey);
 assert.equal(receiptWake(j,start+24*hour),null);assert.equal(j.attempts,1);assert.equal(j.nextAt,start+60000);
});
test('duplicate wake executes once; exact COMPLETE reread is required',async t=>{
 const h=harness(t,{dispatch:async(scope,h)=>{assert.equal(scope.event.jobId,h.job.id);h.job={...h.job,state:'COMPLETE'};return {ok:true};}}),e=receiptWake(h.job,start);
 const results=await Promise.all([h.receiver.receive(e),h.receiver.receive(e)]);
 assert.equal(results[0].status,'COMPLETE');assert.equal(h.calls,1);assert.equal(h.delivery.get(e).status,'COMPLETE');
});
test('failed, thrown, unconfirmed and mismatched dispatches never mark success or blindly replay',async t=>{
 for(const kind of ['failed','throw','not-complete','different-snapshot']){
  await t.test(kind,async t=>{
   const h=harness(t,{dispatch:async(_,h)=>{if(kind==='throw')throw Error('fixture');if(kind==='failed')h.job={...h.job,state:'COMPLETE'};if(kind==='different-snapshot')h.job={...h.job,state:'COMPLETE',snapshot:'b'.repeat(64)};return {ok:kind!=='failed'};}}),e=receiptWake(h.job,start);
   assert.equal((await h.receiver.receive(e)).status,'QUARANTINED');assert.equal(h.delivery.get(e).status,'QUARANTINED');
   h.job=fresh();await h.receiver.receive(e);h.now=start+60000;await h.receiver.receive(receiptWake(h.job,start+60000));assert.equal(h.calls,1);
  });
 }
});
test('persisted finite issue allows only a later original availability window',async t=>{
 const h=harness(t,{dispatch:async(_,h)=>{h.job={...h.job,lastIssue:{code:'AUTH_REQUIRED',actor:'fixture',at:new Date(start).toISOString()}};return {ok:true};}}),e=receiptWake(h.job,start);
 assert.equal((await h.receiver.receive(e)).status,'DEFERRED');assert.equal(h.delivery.get(e).status,'DEFERRED');
 await h.receiver.receive(e);assert.equal(h.calls,1);
 h.now=start+60000;await h.receiver.receive(receiptWake(h.job,start+60000));assert.equal(h.calls,2);
});
test('live claim defers one exact reread and never clears the durable lease',async t=>{
 const j=fresh(),h=harness(t,{job:{...j,state:'CLAIMED',lease:'lease',leaseUntil:start+hour}}),e=receiptWake(j,start);
 await h.receiver.receive(e);await h.receiver.receive(e);assert.equal(h.calls,0);assert.equal(h.deferred.length,1);assert.equal(h.deferred[0].ms,60000);
 assert.equal(h.job.lease,'lease');h.now=start+hour;h.deferred[0].fn();await h.receiver.receive(e);assert.equal(h.calls,0);assert.equal(h.job.lease,'lease');
});
test('WRITE_STARTED survives 24h only as readback; normal STOCK exact result enforced',async t=>{
 const stock={...request,purpose:'STOCK',inventoryId:'inv',inventoryVersion:'v1',externalId:'listing',imageKeys:['inventory/photo.jpg'],targetQuantity:0};
 const j={...newDesktopJob(stock,start),state:'WRITE_STARTED',writeStartedAt:new Date(start).toISOString()};
 const c={...candidate,state:'DONE',externalListingId:'listing',result:{sourceId:'inv',remainingQuantity:0}};
 const h=harness(t,{job:j,c,dispatch:async scope=>{assert.equal(scope.mode,'RECONCILE_ONLY');return {ok:false};}});h.now=start+48*hour;
 const e=receiptWake(j,start+48*hour);assert.equal(validateDesktopWake(e,j,c,start+48*hour).mode,'RECONCILE_ONLY');
 assert.equal(validateDesktopWake(e,j,{...c,result:{sourceId:'other',remainingQuantity:0}},start+48*hour).status,'EXCLUDED');
 await h.receiver.receive(e);assert.equal(h.calls,1);assert.equal(h.job.writeStartedAt,j.writeStartedAt);
});
test('subscription precedes one bounded disconnect catchup; duplicate replay stays harmless',async t=>{
 const h=harness(t),e=receiptWake(h.job,start),order=[];let callback;
 const transport={subscribe:async cb=>{order.push('subscribe');callback=cb;return {close:async()=>order.push('close')};}};
 const outbox={catchup:async()=>{order.push('catchup');callback(e);return {events:[e],truncated:false};}};
 const first=await connectDesktopWake({transport,outbox,receiver:h.receiver});await first.close();
 const second=await connectDesktopWake({transport,outbox,receiver:h.receiver});await second.close();
 assert.deepEqual(order,['subscribe','catchup','close','subscribe','catchup','close']);assert.equal(h.calls,1);
 await assert.rejects(connectDesktopWake({transport,outbox:{catchup:async()=>({events:[],truncated:true})},receiver:h.receiver}),/CATCHUP_LIMIT/);
});
test('OS ownership and local journal survive restart without duplicate consumers',t=>{
 const dir=directory(t),first=openDesktopDelivery(dir),j=fresh(),e=receiptWake(j,start);
 assert.throws(()=>openDesktopDelivery(dir),/OWNER_BUSY/);first.start(e,{model:'fixture'});first.close();
 const second=openDesktopDelivery(dir);try{assert.equal(second.get(e).status,'QUARANTINED');assert.throws(()=>second.start(e,{}),/DELIVERY_EXISTS/);}finally{second.close();}
});

test('a killed owner releases the OS lock; uncertain old work stays quarantined while new work can start',async t=>{
 const dir=directory(t),e=receiptWake(fresh(),start),initial=openDesktopDelivery(dir);
 initial.start(e,{mode:'NORMAL_UI'});initial.close();
 const ownerPath=path.join(dir,'desktop-wake-owner.sqlite'),marker=path.join(dir,'desktop-wake.owner');
 const code="const {DatabaseSync}=require('node:sqlite'),fs=require('node:fs');const db=new DatabaseSync(process.argv[1]);db.exec('BEGIN EXCLUSIVE');fs.writeFileSync(process.argv[2],JSON.stringify({pid:process.pid,token:'crash-fixture'}));console.log('READY');setInterval(()=>{},1000);";
 const child=spawn(process.execPath,['-e',code,ownerPath,marker],{stdio:['ignore','pipe','pipe'],windowsHide:true});
 t.after(()=>{if(child.exitCode===null)child.kill();});
 await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('fixture child not ready')),5000);child.once('error',reject);child.stdout.once('data',()=>{clearTimeout(timeout);resolve();});});
 assert.throws(()=>openDesktopDelivery(dir),/OWNER_BUSY/);
 const exited=new Promise(resolve=>child.once('close',resolve));child.kill();await exited;
 const recovered=openDesktopDelivery(dir);
 try{
  assert.equal(recovered.get(e).status,'QUARANTINED');
  assert(fs.readdirSync(dir).some(n=>n.startsWith('desktop-wake.owner.recovered-')));
  const next=receiptWake(newDesktopJob({...request,candidateId:'d'.repeat(64)},start),start);
  recovered.start(next,{mode:'NORMAL_UI'});assert.equal(recovered.get(next).status,'DISPATCHING');
 }finally{recovered.close();}
});

test('BASE and authenticated Yahoo sales wake their separate Mercari STOCK target without reusing sold-channel IDs',()=>{
 const j=newDesktopJob({...request,purpose:'STOCK',inventoryId:'inv',inventoryVersion:'v1',externalId:'mercari-target',imageKeys:['inventory/photo.jpg'],targetQuantity:0},start),e=receiptWake(j,start);
 const done={...candidate,state:'DONE',result:{sourceId:'inv',remainingQuantity:0}};
 const base={...done,channel:'BASE',source:'BASE_API',senderAuthenticated:undefined,externalListingId:'base-sold'};
 const yahoo={...done,channel:'YAHOO',source:'GMAIL',senderAuthenticated:true,externalListingId:'yahoo-sold'};
 for(const c of [base,yahoo])assert.equal(validateDesktopWake(e,j,c,start).status,'READY');
 for(const c of [{...base,baseDispatchStatus:'cancelled'},{...base,source:'GMAIL'},{...yahoo,senderAuthenticated:false},{...base,result:{sourceId:'other',remainingQuantity:0}},{...done,channel:'DIRECT',source:'DIRECT'}])assert.equal(validateDesktopWake(e,j,c,start).status,'EXCLUDED');
});

test('a healthy connection schedules mandatory readback after an unknown write, without admitting another normal write',async t=>{
 for(const failure of ['failed','thrown'])await t.test(failure,async t=>{
  const j=newDesktopJob({...request,purpose:'STOCK',inventoryId:'inv',inventoryVersion:'v1',externalId:'listing',imageKeys:['inventory/photo.jpg'],targetQuantity:0},start);
  const c={...candidate,state:'DONE',externalListingId:'listing',result:{sourceId:'inv',remainingQuantity:0}};
  const modes=[];
  const h=harness(t,{job:j,c,dispatch:async(scope,h)=>{
   modes.push(scope.mode);
   if(scope.mode==='NORMAL_UI'){
    h.job={...h.job,state:'WRITE_STARTED',writeStartedAt:new Date(start+1).toISOString(),leaseUntil:start+1000};
    if(failure==='thrown')throw Error('lost acknowledgement');return {ok:false};
   }
   assert.equal(scope.mode,'RECONCILE_ONLY');h.job={...h.job,state:'COMPLETE'};return {ok:true};
  }});
  const normal=receiptWake(j,start);assert.equal((await h.receiver.receive(normal)).status,'QUARANTINED');
  assert.equal(h.deferred.length,1);assert.equal(h.deferred[0].ms,1);
  const readback=receiptWake(h.job,start+1000);assert.notEqual(readback.wakeKey,normal.wakeKey);
  assert.equal(h.delivery.get(readback,'NORMAL_UI').status,'QUARANTINED');assert.equal(h.delivery.get(readback,'RECONCILE_ONLY'),undefined);
  h.now=start+1000;h.deferred[0].fn();await h.receiver.receive(readback);
  assert.deepEqual(modes,['NORMAL_UI','RECONCILE_ONLY']);assert.equal(h.delivery.get(readback).status,'COMPLETE');
 });
});

test('activation holds pre-existing receipts and observation mode never starts a worker',async t=>{
 const old=harness(t,{receiverOptions:{enabledAt:start+1}}),e=receiptWake(old.job,start);
 assert.equal((await old.receiver.receive(e)).status,'LEGACY_HOLD');assert.equal(old.calls,0);
 const observed=harness(t,{receiverOptions:{enabledAt:start,observeOnly:true}}),freshEvent=receiptWake(observed.job,start);
 assert.equal((await observed.receiver.receive(freshEvent)).status,'OBSERVED');assert.equal(observed.calls,0);assert.equal(observed.delivery.get(freshEvent),undefined);
 const retried={...newDesktopJob(request,start+2),availabilityRetries:[{createdAt:new Date(start).toISOString()}]};
 const legacyRetry=harness(t,{job:retried,receiverOptions:{enabledAt:start+1}});legacyRetry.now=start+2;
 assert.equal((await legacyRetry.receiver.receive(receiptWake(retried,start+2))).status,'LEGACY_HOLD');assert.equal(legacyRetry.calls,0);
});

function memoryDb(){
 const rows=new Map(),commands=[];let fail=false;
 const key=i=>`${i.TableName}:${(i.Key??i.Item).pk}`;
 const check=i=>{const old=rows.get(key(i));if(i.ConditionExpression==='attribute_not_exists(pk)'&&old||i.ConditionExpression==='#v=:v'&&old?.version!==i.ExpressionAttributeValues[':v']||i.ConditionExpression==='#e.#k=:key'&&old?.event?.wakeKey!==i.ExpressionAttributeValues[':key'])throw Object.assign(Error('conflict'),{name:'ConditionalCheckFailedException'});};
 const apply=i=>{
  if(i.Item){rows.set(key(i),structuredClone(i.Item));return;}
  const old=rows.get(key(i));
  if(i.UpdateExpression==='ADD jobIds :ids'||i.UpdateExpression==='DELETE jobIds :ids'){
   const ids=new Set(old?.jobIds);for(const id of i.ExpressionAttributeValues[':ids'])i.UpdateExpression.startsWith('ADD')?ids.add(id):ids.delete(id);
   rows.set(key(i),{...old,...i.Key,jobIds:ids});return;
  }
  rows.set(key(i),{...old,...i.Key,event:structuredClone(i.ExpressionAttributeValues[':e'])});
 };
 return {rows,commands,set failTransaction(v){fail=v;},async send(cmd){
  commands.push(cmd);
  if(cmd instanceof GetCommand){assert.equal(cmd.input.ConsistentRead,true);return {Item:structuredClone(rows.get(key(cmd.input)))};}
  if(cmd instanceof PutCommand){check(cmd.input);apply(cmd.input);return {};}
  if(cmd instanceof TransactWriteCommand){if(fail)throw Error('fixture atomic failure');for(const w of cmd.input.TransactItems)check(w.Put??w.Update??w.ConditionCheck);for(const w of cmd.input.TransactItems)if(!w.ConditionCheck)apply(w.Put??w.Update);return {};}
  throw Error('unexpected fixture command');
 }};
}
test('receipt and wake commit atomically; publish is after durability and dedup survives repeated ensure',async()=>{
 const db=memoryDb(),jobs=createDesktopJobStore(db,'workflow',()=>start),outbox=createDesktopWakeStore(db,'workflow',()=>start);
 db.failTransaction=true;await assert.rejects(jobs.ensure(request));assert.equal(db.rows.size,0);db.failTransaction=false;
 const {job}=await jobs.ensure(request),row=db.rows.get('workflow:'+wakePk(job.id));assert.equal(row.event.wakeKey,receiptWake(job,start).wakeKey);
 const writes=db.commands.find(c=>c instanceof TransactWriteCommand&&c.input.TransactItems.some(w=>w.Put?.Item?.id===job.id));assert.equal(writes.input.TransactItems.length,3);
 let published=0;
 await assert.rejects(outbox.publish(job.id,async()=>{assert(db.rows.has('workflow:'+job.pk));throw Error('offline');}));assert(!db.rows.get('workflow:'+wakePk(job.id)).publishedKey);
 await outbox.publish(job.id,async e=>{published++;assert.deepEqual(e,row.event);});
 await jobs.ensure(request);await outbox.publish(job.id,async()=>{published++;});assert.equal(published,1);
});
test('catchup uses only bounded exact consistent reads, including published rows',async()=>{
 const e=receiptWake(fresh(),start);let calls=0;
 const outbox=createDesktopWakeStore({send:async cmd=>{assert(cmd instanceof GetCommand);assert.equal(cmd.input.ConsistentRead,true);calls++;return {Item:cmd.input.Key.pk===WAKE_DIRECTORY?{jobIds:new Set([e.jobId])}:{event:e,publishedKey:e.wakeKey}};}},'workflow');
 const result=await outbox.catchup();assert.equal(calls,2);assert.equal(result.truncated,false);assert.deepEqual(result.events,[e]);
 const excess=createDesktopWakeStore({send:async()=>({Item:{jobIds:new Set(Array.from({length:MAX_PENDING_WAKES+1},(_,n)=>n.toString(16).padStart(64,'0')))}})},'workflow');assert.equal((await excess.catchup()).truncated,true);
});
test('publisher signs IAM only, confirms GraphQL acknowledgement and preserves errors',async()=>{
 const e=receiptWake(fresh(),start),credentials={accessKeyId:'fixture',secretAccessKey:'fixture'},endpoint='https://fixture.appsync-api.us-west-2.amazonaws.com/graphql';let calls=0;
 const publish=createDesktopWakePublisher(endpoint,'us-west-2',async()=>credentials,async(url,options)=>{calls++;assert.match(options.headers.authorization,/AWS4-HMAC-SHA256/);assert(!('x-api-key'in options.headers));assert.equal(options.redirect,'error');assert.deepEqual(JSON.parse(options.body).variables,e);return {ok:true,json:async()=>({data:{publishDesktopWake:e}})};});
 await publish(e);assert.equal(calls,1);
 await assert.rejects(createDesktopWakePublisher(endpoint,'us-west-2',async()=>credentials,async()=>({ok:true,json:async()=>({errors:[{message:'denied'}]})}))(e),/UNCONFIRMED/);
});

test('private transport probe carries only nonexistent sentinel IDs and never becomes executable work',async()=>{
 let sent;
 const result=await probeDesktopWake(async event=>{sent=event;},start);
 assert.equal(result.published,true);assert.equal(result.mode,'DESKTOP_WAKE_PROBE');
 for(const key of ['jobId','candidateId','snapshot'])assert.equal(sent[key],'0'.repeat(64));
 assert.equal(validateDesktopWake(sent,undefined,undefined,start).status,'STALE');
 await assert.rejects(probeDesktopWake(async()=>{throw Error('denied');},start),/denied/);
});
function resolver(arn,role,publish){
 const source=desktopWakeResolverCode(arn,role,publish).replace("import {util} from '@aws-appsync/utils';",'').replaceAll('export function','function');
 const util={unauthorized(){throw Error('UNAUTHORIZED');},error(s){throw Error(s);}};
 return vm.runInNewContext(source+'; request',{util});
}
test('actual scoped resolver denies unauthenticated, Cognito, foreign IAM and role-prefix tricks',()=>{
 const arn='arn:aws:iam::123456789012:role/publisher',request=resolver(arn,'publisher',true),event=receiptWake(fresh(),start);
 for(const identity of [undefined,{}, {claims:{'cognito:groups':['ADMIN']}},{userArn:'arn:aws:iam::123456789012:role/other'},{userArn:'arn:aws:sts::123456789012:assumed-role/publisher-extra/session'},{userArn:'arn:aws:sts::000000000000:assumed-role/publisher/session'}])assert.throws(()=>request({identity,args:event}),/UNAUTHORIZED/);
 for(const userArn of [arn,'arn:aws:sts::123456789012:assumed-role/publisher/session'])assert.equal(request({identity:{userArn},args:event}).payload.wakeKey,event.wakeKey);
 assert.throws(()=>request({identity:{userArn:arn},args:{...event,jobId:'malformed'}}),/WAKE_INVALID/);
 assert.throws(()=>resolver('',undefined,false)({identity:{userArn:arn}}),/UNAUTHORIZED/);
 const subscriber=resolver('arn:aws:iam::123456789012:role/subscriber','subscriber',false);
 assert.throws(()=>subscriber({identity:{userArn:arn}}),/UNAUTHORIZED/);assert.equal(subscriber({identity:{userArn:'arn:aws:sts::123456789012:assumed-role/subscriber/session'}}).payload,null);
});
test('installed schema/CDK keeps IAM fields private and grants only exact publisher fields',()=>{
 assert.equal(typeof a.subscription,'function');
 assert.throws(()=>a.schema({Hint:a.customType({id:a.string()}),publish:a.mutation().returns(a.ref('Hint')).authorization(allow=>allow.authenticated('identityPool')).handler(a.handler.custom({entry:'./never-executed.js'}))}).transform(),/identityPool-based auth/);
 const base={transform:()=>({schema:'type Query { fixture: String }\ntype Mutation { existing: String @aws_api_key }'})},s=withDesktopWakeSchema(base).transform().schema,ast=parse(s);
 for(const type of ['Mutation','Subscription']){const f=ast.definitions.find(d=>d.name?.value===type).fields.find(f=>f.name.value===(type==='Mutation'?'publishDesktopWake':'onDesktopWake'));assert.deepEqual(f.directives.filter(d=>d.name.value!=='aws_subscribe').map(d=>d.name.value),['aws_iam']);}
 assert(s.includes('existing: String @aws_api_key'));
 const app=new App(),stack=new Stack(app,'Fixture',{env:{account:'123456789012',region:'us-west-2'}}),api=new GraphqlApi(stack,'Api',{name:'fixture',definition:Definition.fromSchema({bind:api=>({apiId:api.apiId,definition:s})}),authorizationConfig:{defaultAuthorization:{authorizationType:AuthorizationType.API_KEY},additionalAuthorizationModes:[{authorizationType:AuthorizationType.IAM}]}}),role=new Role(stack,'Publisher',{roleName:'publisher',assumedBy:new ServicePrincipal('lambda.amazonaws.com')});
 const resources=configureDesktopWakeApi(api,role,'arn:aws:iam::123456789012:role/subscriber');assert.equal(resources.length,7);
 const template=Template.fromStack(stack).toJSON();
 const resolvers=Object.values(template.Resources).filter(r=>r.Type==='AWS::AppSync::Resolver');assert.equal(resolvers.length,2);for(const r of resolvers)assert.equal(r.Properties.Runtime.Name,'APPSYNC_JS');
 const policies=Object.values(template.Resources).filter(r=>r.Type==='AWS::IAM::Policy');const actions=policies.flatMap(p=>p.Properties.PolicyDocument.Statement).filter(s=>s.Action==='appsync:GraphQL');assert.equal(actions.length,1);assert.equal(actions[0].Resource.length,7);assert(!JSON.stringify(actions).includes('/types/Subscription/'));
});
test('bounded worker uses clean localEnvironment and exact UI guards without launching CLI in tests',async t=>{
 const e=receiptWake(fresh(),start),cwd=directory(t);let call;
 const original=process.env.CODEX_TEST_IPC;process.env.CODEX_TEST_IPC='must-not-inherit';
 try{await desktopWakeWorker({cwd,origin:'https://fixture.example/',execute:async c=>{call=c;return {ok:false,stdout:'private-customer-text',stderr:'private-session-material'};}})({event:e,mode:'RECONCILE_ONLY'});}finally{if(original===undefined)delete process.env.CODEX_TEST_IPC;else process.env.CODEX_TEST_IPC=original;}
 assert.equal(call.file,DESKTOP_CODEX);assert.equal(call.timeoutMs,600000);assert(call.args.includes('--ephemeral'));assert(call.args.includes('gpt-6.1-terra'));assert(call.args.includes('model_reasoning_effort="low"'));assert(call.args.includes('forced_login_method="chatgpt"'));assert(!Object.keys(call.env).some(k=>k.startsWith('CODEX_')||k==='OPENAI_API_KEY'));
 assert(call.input.includes('https://fixture.example/inventory/sale-candidates/desktop?id='+e.jobId+'&candidate='+e.candidateId+'&snapshot='+e.snapshot));
 assert(call.input.includes(e.jobId));assert(call.input.includes(e.candidateId));assert(call.input.includes('read back only'));assert(call.input.includes('one-time lease'));assert(call.input.includes('PAUSED'));
 const evidence=fs.readFileSync(path.join(cwd,'runs',e.wakeKey,'execution.json'),'utf8');assert(!evidence.includes('private-'));assert.equal(JSON.parse(evidence).model,'gpt-6.1-terra');
});

class FakeSocket{
 static instances=[];listeners=new Map();sent=[];
 constructor(url,protocols){this.url=url;this.protocols=protocols;FakeSocket.instances.push(this);}
 addEventListener(name,fn){this.listeners.set(name,fn);}
 send(value){this.sent.push(JSON.parse(value));}
 close(){this.listeners.get('close')?.();}
 async emit(name,value){await this.listeners.get(name)?.(value);}
 async message(value){await this.emit('message',{data:JSON.stringify(value)});}
}
test('IAM websocket rejects pre-auth data, server errors and malformed events; no public transport',async()=>{
 const transport=createIamDesktopTransport({endpoint:'https://fixture.appsync-api.us-west-2.amazonaws.com/graphql',region:'us-west-2',credentials:async()=>({accessKeyId:'fixture',secretAccessKey:'fixture'}),WebSocketImpl:FakeSocket});
 const events=[];let pending=transport.subscribe(e=>events.push(e));const rejected=assert.rejects(pending,/SUBSCRIPTION_FAILED/);await new Promise(r=>setImmediate(r));let ws=FakeSocket.instances.at(-1);
 await ws.message({type:'data',id:'desktop-wake',payload:{data:{onDesktopWake:receiptWake(fresh(),start)}}});await rejected;assert.equal(events.length,0);
 pending=transport.subscribe(e=>events.push(e));await new Promise(r=>setImmediate(r));ws=FakeSocket.instances.at(-1);
 const headers=JSON.parse(Buffer.from(ws.protocols[1].slice(7),'base64url'));assert.match(headers.Authorization,/AWS4-HMAC-SHA256/);assert(!headers['x-api-key']);
 await ws.emit('open');await ws.message({type:'connection_ack',payload:{connectionTimeoutMs:1000}});assert.equal(ws.sent.at(-1).type,'start');assert.match(ws.sent.at(-1).payload.extensions.authorization.Authorization,/AWS4-HMAC-SHA256/);
 await ws.message({type:'start_ack',id:'desktop-wake'});const connection=await pending;
 const e=receiptWake(fresh(),start);await ws.message({type:'data',id:'desktop-wake',payload:{data:{onDesktopWake:e}}});assert.equal(events.length,1);
 await ws.message({type:'data',id:'desktop-wake',payload:{data:{onDesktopWake:{...e,customer:'forbidden'}}}});assert.equal((await connection.closed).status,'DISCONNECTED');assert.equal(events.length,1);
});

test('abandoned fresh claims recover once in the next eligible window without replay',async t=>{
 for(const reason of ['timeout','exit','cancel','write']){
  const h=harness(t,{dispatch:async(_,h)=>{
   if(h.calls===2){h.job={...h.job,state:'COMPLETE'};return {ok:true};}
   h.job={...h.job,state:'CLAIMED',lease:'fresh',leaseUntil:start+900000,updatedAt:new Date(start).toISOString(),...(reason==='write'?{preWriteEvidence:{}}:{})};
   return {ok:reason!=='timeout',reason};
  }});
  const event=receiptWake(h.job,start),out=await h.receiver.receive(event);
  if(reason==='write'){assert.equal(out.status,'QUARANTINED');assert.equal(h.deferred.length,0);continue;}
  assert.equal(out.status,'DEFERRED');assert.equal(h.deferred.length,1);
  assert.equal(h.deferred[0].ms,60000);
  h.now=start+60000;
  h.deferred[0].fn();await h.receiver.receive(event);
  assert.equal(h.calls,1);
  h.now=start+1120000;
  if(reason==='cancel')h.c={...h.c,deletedAt:new Date(start+hour).toISOString()};
  const next=receiptWake(h.job,start+1120000);
  h.deferred[1].fn();await h.receiver.receive(event);
  assert.equal(h.calls,reason==='cancel'?1:2);
  if(reason!=='cancel')assert.equal(h.delivery.get(next).status,'COMPLETE');
 }
});
test('worker instructions distinguish order from listing and skip matching stock writes',async t=>{
 const event=receiptWake(fresh(),start),inputs=[];
 const dispatch=desktopWakeWorker({cwd:directory(t),origin:'https://fixture.example/',execute:async c=>{inputs.push(c.input);return {ok:true};}});
 for(const purpose of ['IDENTIFY_SALE','STOCK'])await dispatch({event,mode:'NORMAL_UI',receipt:{purpose,externalId:'abc123abc123abc123abc1'},shopId:'def123def123def123def1'});
 assert.ok(inputs[1].includes('https://mercari-shops.com/seller/shops/def123def123def123def1/products/abc123abc123abc123abc1'));
 assert.ok(!inputs[0].includes('abc123abc123abc123abc1'));
 assert.match(inputs[0],/商品名検索/);assert.match(inputs[0],/商品ページ/);
 assert.match(inputs[1],/Do NOT startWrite/);assert.match(inputs[1],/変更後の読取結果を保存/);
});
