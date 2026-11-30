import assert from 'node:assert/strict';
import test from 'node:test';
import {MarkdownController,MarkdownRejectedError,type MarkdownPorts} from '../src/domain/markdown';
import type {MarkdownData,MarkdownJob,MarkdownQueueRequest,MarkdownRow} from '../../lib/listing/markdown';
const row:MarkdownRow={id:'one',name:'長い商品名',displayId:'BELLO-1',imageUrl:null,updatedAt:'v1',purchaseAmount:1000,shipping:200,totalCost:1200,sellingDays:30,quantity:1,saleStartDate:null,alreadyWholesale:false,eligible:true,channels:{YAHOO:{currentPrice:10000,active:true,listingId:'y'},BASE:{currentPrice:12000,active:true,listingId:'b'},MERCARI_SHOPS:{currentPrice:13000,active:true,listingId:'m'}}};
const data:MarkdownData={items:[row,{...row,id:'blocked',eligible:false}],canEdit:true,checkedAt:null,snapshotVersion:'s1',warnings:[],unlinkedCount:0,ambiguousCount:0};
const job:MarkdownJob={id:'job-1',status:'queued',createdAt:'now',updatedAt:'now',items:[]};
test('Yahoo terms default to unchecked, block queue until consent and reset after editing',async()=>{const sent:MarkdownQueueRequest[]=[];const c=setup(async request=>{sent.push(request);return job;});await c.load();c.selectAll();c.setPrice('one','9000');c.review();assert.equal(c.state.termsAccepted,false);await c.submit();assert.equal(sent.length,0);c.acceptTerms(true);c.back();assert.equal(c.state.termsAccepted,false);c.review();c.acceptTerms(true);await c.submit();assert.equal(sent.length,1);assert.equal(sent[0].termsAccepted,true);});
function setup(queue:MarkdownPorts['queue']=async()=>job){return new MarkdownController({load:async()=>data,queue,jobs:async()=>[],status:async()=>null,newMutationId:()=> 'stable-mutation'});}
test('initial empty prices and blocked records never enter a request',async()=>{let sends=0;const c=setup(async()=>{sends++;return job;});await c.load();assert.deepEqual(c.state.prices,{});c.selectAll();assert.deepEqual(c.state.selected,['one']);c.review();assert.equal(c.state.confirm,false);await c.submit();assert.equal(sends,0);c.setPrice('one','9000');c.review();assert.equal(c.state.confirm,true);assert.deepEqual(c.plans[0].plan.channels.map(p=>p.newPrice),[9000,11000,12000]);});
test('bulk changes selected rows only, percent floors yen and preserves channel differences',async()=>{const c=setup();await c.load();c.selectAll();c.applyBulk('11','percent');assert.equal(c.state.prices.one,'8900');assert.equal(c.state.prices.blocked,undefined);assert.equal(c.plans[0].plan.channels[1].newPrice,10900);c.applyBulk('10000','yen');c.review();assert.equal(c.state.confirm,false);});
test('unknown acceptance locks changes and reconciles identical mutation without duplicate intent',async()=>{const requests:MarkdownQueueRequest[]=[];const c=setup(async request=>{requests.push(request);if(requests.length===1)throw Error('timeout');return job;});await c.load();c.selectAll();c.setPrice('one','9000');c.review();c.acceptTerms(true);await c.submit();assert.equal(c.state.unknown,true);c.setPrice('one','1');c.clear();assert.equal(c.state.prices.one,'9000');assert.deepEqual(c.state.selected,['one']);await c.submit();assert.deepEqual(requests[0],requests[1]);assert.equal(c.state.unknown,false);assert.equal(c.state.jobs[0].status,'queued');assert.deepEqual(c.state.prices,{});});
test('explicit rejection permits correction; missing job status never claims success',async()=>{const c=setup(async()=>{throw new MarkdownRejectedError('競合しました');});await c.load();c.selectAll();c.setPrice('one','9000');c.review();c.acceptTerms(true);await c.submit();assert.equal(c.state.unknown,false);assert.equal(c.state.error,'競合しました');await c.refreshJob('absent');assert.match(c.state.error,/成功とは確認できていません/);});

test('stale catalog refreshes once for editors and never queues a price change', async()=>{
 for(const canEdit of [true,false]){
  const reads:boolean[]=[];
  const controller=new MarkdownController({
   load:async(refresh=false)=>{reads.push(refresh);return {...data,canEdit,catalogStale:true};},
   queue:async()=>assert.fail('unexpected write'),jobs:async()=>[],status:async()=>null,newMutationId:()=> 'unused',
  });
  await controller.load();
  await controller.load();
  assert.deepEqual(reads,canEdit?[false,true,false]:[false,false]);
 }
});
