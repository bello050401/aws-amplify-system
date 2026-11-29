import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRecordedChannelSaleGuard} from './recordedChannelSale';
import {canRecoverMissingBinding,canReclassifyRecordedSale} from './automationEligibility';
import type {SaleCandidate} from './model';
const c={channel:'BASE',orderId:'order',state:'PENDING',source:'BASE_API',receivedAt:'2026-11-28T00:00:00Z',externalListingId:'166992886'} as SaleCandidate;
test('exact channel/order legacy manual split blocks whole order; snapshots shared and refreshed before mutation',async()=>{
 let reads=0;const guard=createRecordedChannelSaleGuard({send:async()=>{reads++;return {Items:reads===1?[]:[{id:'sold-split',market:'ベイス',externalProductId:'order',saleEndDate:'2026-11-28'}]};}},'inventory');
 assert.equal(await guard(c),false);assert.equal(await guard(c),false);assert.equal(reads,1);assert.equal(await guard(c,true),true);assert.equal(await guard(c,true),true);assert.equal(reads,3);
 assert.equal(await guard({...c,channel:'YAHOO'},true),false);assert.equal(await guard({...c,orderId:'other'},true),false);assert.equal(await guard({...c,state:'DONE'},true),false);assert.equal(reads,5);
});
test('read error and truncated scan fail closed and never cache a negative result',async()=>{
 for(const send of [async()=>{throw Error('offline');},async()=>({Items:[],LastEvaluatedKey:{id:'more'}})]){
  const guard=createRecordedChannelSaleGuard({send},'inventory');await assert.rejects(()=>guard(c),/CHANNEL_RECORDED_SALE_CHECK_UNAVAILABLE/);await assert.rejects(()=>guard(c,true),/CHANNEL_RECORDED_SALE_CHECK_UNAVAILABLE/);
 }
});
test('binding recovery only once for post-enable pending notification; no completed, historical, other attention replay',()=>{
 const job={state:'SALE_AUTO_ATTENTION',reason:'NOT_UNIQUE'};const enabled='2026-11-21T00:00:00Z';assert.equal(canRecoverMissingBinding(c,job,enabled),true);
 for(const j of [{...job,bindingRecoveryVersion:1},{...job,saleAt:'known'},{...job,reason:'ORDER_REVIEW'},{...job,state:'SALE_AUTO_COMPLETE'}])assert.equal(canRecoverMissingBinding(c,j,enabled),false);
 for(const row of [{...c,state:'DONE'},{...c,result:{}},{...c,source:'DIRECT'},{...c,receivedAt:'2026-11-01T00:00:00Z'},{...c,externalListingId:undefined}])assert.equal(canRecoverMissingBinding(row as SaleCandidate,job,enabled),false);
});
test('managed DONE sibling with exact sold row proof does not block another BASE line; legacy or same line holds',async()=>{
 const current={...c,id:'candidate-b',orderLineId:'line-b'};
 const managed={id:'candidate-a',orderLineId:'line-a',channel:'BASE',orderId:'order',state:'DONE',result:{soldId:'sold-a'}};
 const guard=createRecordedChannelSaleGuard({send:async cmd=>({Items:cmd.input.TableName==='inventory'?[{id:'sold-a',market:'ベイス',externalProductId:'order',saleEndDate:'2026-11-28'}]:[managed]})},'inventory','candidates');
 assert.equal(await guard(current),false);managed.orderLineId='line-b';assert.equal(await guard(current,true),true);managed.orderLineId='';assert.equal(await guard(current,true),true);managed.orderLineId='line-a';managed.result.soldId='different';assert.equal(await guard(current,true),true);
});
test('fresh sell-boundary read catches a manual sale appearing after prepare',async()=>{
 let rows:Record<string,unknown>[]=[];const guard=createRecordedChannelSaleGuard({send:async()=>({Items:rows})},'inventory');
 assert.equal(await guard(c,true),false);rows=[{id:'manual-split',market:'ベイス',externalProductId:'order',saleEndDate:'2026-11-28'}];assert.equal(await guard(c,true),true);
});
test('Yahoo same-order split/reservation with no sale date blocks replay and leaves DONE continuation available',async()=>{
 const yahoo={...c,id:'yahoo-candidate',channel:'YAHOO' as const,orderId:'h1253851506'};
 const child={id:'cb32db1e-3253-40b9-b404-a8246837824e',market:'ヤフオク',externalProductId:'h1253851506',salePrice:26060,quantity:1};
 const guard=createRecordedChannelSaleGuard({send:async()=>({Items:[child]})},'inventory');
 assert.equal(await guard(yahoo),true);assert.equal(await guard(yahoo,true),true);assert.equal(await guard({...yahoo,state:'DONE'},true),false);
 assert.equal(await guard({...yahoo,orderId:'other'},true),false);assert.equal(await guard({...yahoo,channel:'BASE'},true),false);
});
test('WAITING Yahoo source reservation holds exact auction without changed market/order/date; unrelated active listing does not',async()=>{
 const yahoo={...c,channel:'YAHOO' as const,orderId:'h1253851506'};
 let row:Record<string,unknown>={id:'source',customFields:JSON.stringify({__belloYahooPayment:{auctionId:'h1253851506',candidateId:'candidate',state:'WAITING',quantityDeferred:true}})};
 const guard=createRecordedChannelSaleGuard({send:async()=>({Items:[row]})},'inventory');assert.equal(await guard(yahoo,true),true);
 row={id:'source',customFields:{__belloYahooPayment:{auctionId:'h1253851506',state:'WAITING'}}};assert.equal(await guard(yahoo,true),true);
 row={id:'source',customFields:JSON.stringify({auctionId:'h1253851506'})};assert.equal(await guard(yahoo,true),false);
 row={id:'source',customFields:JSON.stringify({__belloYahooPayment:{auctionId:'different',state:'WAITING'}})};assert.equal(await guard(yahoo,true),false);
 row={id:'source',market:'ヤフオク',externalProductId:'h1253851506',saleEndDate:null};assert.equal(await guard(yahoo,true),true);
});

test('obsolete binding error may only enter exact-record reclassification once',()=>{
 const job={state:'SALE_AUTO_ATTENTION',reason:'SALE_BINDING_LISTING_CHANGED'};assert.equal(canReclassifyRecordedSale(c,job,'2026-11-21'),true);assert.equal(canReclassifyRecordedSale(c,{...job,bindingRecoveryVersion:1},'2026-11-21'),false);assert.equal(canReclassifyRecordedSale({...c,state:'DONE'},job,'2026-11-21'),false);assert.equal(canRecoverMissingBinding(c,job,'2026-11-21'),false);
});
test('dateless Yahoo child reclassification persists hold with zero stock/EC/preflight calls',async()=>{
 const {runAutomaticSale}=await import('./automationCore');
 const yahoo={...c,id:'yahoo',channel:'YAHOO' as const,orderId:'h1253851506'};
 const guard=createRecordedChannelSaleGuard({send:async()=>({Items:[{id:'sold-child',market:'ヤフオク',externalProductId:'h1253851506',saleEndDate:null}]})},'inventory');
 let saves=0;const forbidden=async()=>{throw Error('Must not execute');};
 const job:import('./automationCore').AutomationJob={id:'AUTO:yahoo',candidateId:'yahoo',state:'SALE_AUTO_ACTIVE',phase:'IDENTIFY',receivedAt:'2026-11-28',createdAt:'2026-11-28',updatedAt:'2026-11-28',attempts:3,version:'v',bindingRecoveryVersion:1};
 await runAutomaticSale(job,{now:()=>Date.parse('2026-11-29'),candidate:async()=>yahoo,save:async()=>{saves++;},decide:async value=>{assert.equal(await guard(value),true);return {kind:'REVIEW',reason:'CHANNEL_ORDER_ALREADY_RECORDED'};},prepare:forbidden,sell:forbidden,review:forbidden,execute:forbidden});
 assert.equal(job.state,'SALE_AUTO_ATTENTION');assert.equal(job.reason,'CHANNEL_ORDER_ALREADY_RECORDED');assert.equal(job.bindingRecoveryVersion,1);assert.equal(saves,1);
});
