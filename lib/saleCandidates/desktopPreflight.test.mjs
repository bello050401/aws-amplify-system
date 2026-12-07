import test from 'node:test';
import assert from 'node:assert/strict';
import {desktopPreflight,MANUAL_EXCLUDED_ORDERS} from './desktopPreflight.mjs';
const start=Date.parse('2026-12-01T00:00:00Z'),hour=3600000;
const c={id:'a'.repeat(64),state:'PENDING',channel:'MERCARI',source:'GMAIL',orderId:'order-new',orderLineId:'line'};
const job={id:'b'.repeat(64),candidateId:c.id,purpose:'IDENTIFY_SALE',state:'WAITING',createdAt:new Date(start).toISOString(),updatedAt:new Date(start).toISOString(),attempts:1,nextAt:start+6*hour,orderId:c.orderId,orderLineId:c.orderLineId};
const run=(j=job,candidate=c,now=start)=>desktopPreflight({jobs:[j],candidates:candidate?[candidate]:[],automaticJobs:[],now});
test('new durable request is immediately visible; read is repeatable and does not claim/mutate',()=>{const before=structuredClone(job);assert.equal(run().status,'READY');assert.deepEqual(run(),run());assert.deepEqual(job,before);});
test('failures and expired claims obey the original six-hour window; offline time never extends 24h deadline',()=>{
 const failed={...job,lastIssue:{at:new Date(start+hour).toISOString()}};
 assert.equal(run(failed,c,start+5*hour).status,'EMPTY');assert.equal(run(failed,c,start+6*hour).status,'READY');
 assert.equal(run({...job,state:'CLAIMED',leaseUntil:start+hour},c,start+2*hour).status,'EMPTY');
 assert.equal(run({...job,state:'CLAIMED',leaseUntil:start+hour},c,start+6*hour).status,'READY');
 assert.equal(run(failed,c,start+24*hour).status,'EMPTY');
});
test('live leases, complete/attention receipts, removed/manual/cancelled orders never wake',()=>{
 for(const state of ['COMPLETE','ATTENTION'])assert.equal(run({...job,state}).status,'EMPTY');
 assert.equal(run({...job,state:'CLAIMED',leaseUntil:start+hour}).status,'EMPTY');
 for(const state of ['DELETED','ARCHIVED','DONE'])assert.equal(run(job,{...c,state}).status,'EMPTY');
 assert.equal(run(job,null).status,'EMPTY');
 for(const orderId of MANUAL_EXCLUDED_ORDERS)assert.equal(run({...job,orderId},{...c,orderId}).status,'EMPTY');
});
test('unknown writes remain readback-only even after 24h, exact candidate stock result required',()=>{
 const j={...job,purpose:'STOCK',state:'WRITE_STARTED',writeStartedAt:new Date(start).toISOString(),inventoryId:'inv',targetQuantity:0};
 const sold={...c,state:'DONE',result:{sourceId:'inv',remainingQuantity:0}};
 assert.equal(run(j,sold,start+48*hour).ready[0].mode,'RECONCILE_ONLY');
 assert.equal(run(j,{...sold,result:{sourceId:'other',remainingQuantity:0}},start+48*hour).status,'EMPTY');
});
test('mismatched identity and malformed receipts fail closed',()=>{
 assert.equal(run({...job,orderId:'other'}).status,'EMPTY');
 for(const patch of [{purpose:'UNKNOWN'},{createdAt:'bad'},{createdAt:new Date(start+1).toISOString()},{attempts:0}])assert.throws(()=>run({...job,...patch}),/PREFLIGHT_RECEIPT_INVALID/);
});
test('binding checks are recent authenticated pending BASE/Yahoo notices with finite reason; never sale authority',()=>{
 const candidate={...c,channel:'YAHOO',externalListingId:'listing',senderAuthenticated:true,yahooAuthenticatedWonAt:new Date(start).toISOString()};
 const automatic={id:'AUTO:'+c.id,candidateId:c.id,state:'SALE_AUTO_ATTENTION',reason:'NOT_UNIQUE'};
 const check=(p={},a={})=>desktopPreflight({jobs:[],candidates:[{...candidate,...p}],automaticJobs:[{...automatic,...a}],now:start});
 assert.equal(check().ready[0].mode,'VERIFY_EXISTING_LINK_ONLY');
 for(const p of [{senderAuthenticated:false},{state:'DELETED'},{result:{}},{orderId:'d1237674629'},{yahooAuthenticatedWonAt:'2026-11-28T00:00:00Z'},{yahooAuthenticatedWonAt:new Date(start+1).toISOString()}])assert.equal(check(p).status,'EMPTY');
 for(const a of [{reason:'CHANNEL_ORDER_ALREADY_RECORDED'},{bindingRecoveryVersion:1},{saleAt:'already'}])assert.equal(check({},a).status,'EMPTY');
});

test('aggregated PC stock keeps source contribution equal to the recorded remainder',()=>{
 const sold={...c,state:'DONE',result:{sourceId:'inv',remainingQuantity:2}};
 const j={...job,purpose:'STOCK',inventoryId:'inv',targetQuantity:5,stockSnapshot:{quantity:5,fingerprint:'proof',members:[{id:'inv',version:'v1',quantity:2},{id:'other',version:'v1',quantity:3}]}};
 assert.equal(run(j,sold).ready[0].mode,'NORMAL_UI');
 assert.equal(run({...j,stockSnapshot:{...j.stockSnapshot,members:[{id:'inv',version:'v1',quantity:0}]}},sold).status,'EMPTY');
});
