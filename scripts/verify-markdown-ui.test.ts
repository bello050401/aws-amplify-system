import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMarkdownPrice,discountedYahooPrice,toggleMarkdownSelection,readSelectedMarkdownPublicPrices} from '../app/inventory/(protected)/listings/markdownUi';
import {markdownDataView,markdownJobView,markdownViewPlan} from '../app/inventory/(protected)/listings/markdownPresentation';
import type {MarkdownData,MarkdownJob} from '../lib/listing/markdown';
test('empty defaults, invalid money and max50 selection never invent a change',()=>{for(const value of ['', '0','-1','1.5','1e3','9007199254740992'])assert.equal(parseMarkdownPrice(value),null);let selected=new Set<string>();for(let i=0;i<51;i++)selected=toggleMarkdownSelection(selected,String(i));assert.equal(selected.size,50);assert.equal(selected.has('50'),false);assert.equal(toggleMarkdownSelection(selected,'0').size,49);});
test('amount/percentage discount uses current Yahoo price and floors fractional yen',()=>{assert.equal(discountedYahooPrice(20001,'10','percent'),18000);assert.equal(discountedYahooPrice(20000,'1000','yen'),19000);for(const value of ['0','100','-1'])assert.equal(discountedYahooPrice(20000,value,'percent'),null);assert.equal(discountedYahooPrice(null,'10','percent'),null);assert.equal(discountedYahooPrice(1000,'1000','yen'),null);});
const data:MarkdownData={canEdit:true,checkedAt:null,snapshotVersion:'s1',warnings:[],unlinkedCount:0,ambiguousCount:0,items:[{id:'one',name:'全商品名',displayId:'SKU',updatedAt:'v1',imageUrl:null,totalCost:11000,purchaseAmount:10000,shipping:1000,sellingDays:10,quantity:1,saleStartDate:null,alreadyWholesale:false,eligible:true,channels:{YAHOO:{active:true,listingId:'y1',currentPrice:20000},BASE:{active:true,listingId:'b1',currentPrice:22000},MERCARI_SHOPS:{active:true,listingId:'m1',currentPrice:19000}}}]};
test('presentation bridge keeps exact source metadata and shared positive/negative price differences',()=>{const row=markdownDataView(data).items[0];assert.equal(row.source,data.items[0]);assert.equal(row.totalCost,11000);const plan=markdownViewPlan(row,18000);assert.equal(plan.valid,true);assert.deepEqual(plan.channels.map(c=>c.newPrice),[18000,20000,17000]);const blocked=markdownViewPlan({...row,source:{...row.source!,eligible:false,blockReason:'競合'}},18000);assert.equal(blocked.valid,false);assert.equal(blocked.reason,'競合');});
test('attention is terminal but unknown channel remains unknown rather than success',()=>{const job:MarkdownJob={id:'j1',status:'attention',createdAt:'now',updatedAt:'now',items:[{id:'one',name:'商品',channels:[{channel:'YAHOO',status:'unknown',currentPrice:20000,newPrice:18000}]}]};const view=markdownJobView(job);assert.equal(view.terminal,true);assert.equal(view.items[0].channels[0].status,'unknown');assert.equal(view.items[0].channels[0].label,'ヤフオク');});


test('public reads visit only explicit selected rows serially with spacing and stop on rate limit',async()=>{
 const events:string[]=[];let active=0;
 const stopped=await readSelectedMarkdownPublicPrices(['selected-1','selected-2','selected-3'],async id=>{assert.equal(active,0);active++;events.push('read:'+id);await Promise.resolve();active--;return {stopBatch:id==='selected-2',price:id==='selected-2'?null:12000};},(id)=>events.push('result:'+id),async()=>{events.push('wait');});
 assert.equal(stopped?.stopBatch,true);assert.deepEqual(events,['read:selected-1','result:selected-1','wait','read:selected-2','result:selected-2']);
});


test('selected price result waiting ignores old caches and distinguishes verified, failed and changed generations',async()=>{
 const {selectedMarkdownPriceProgress}=await import('../app/inventory/(protected)/listings/markdownUi');
 const items=[{id:'one',updatedAt:'v1'}],at='2026-12-05T01:00:00Z',base={id:'one',updatedAt:'v1',eligible:true};
 assert.equal(selectedMarkdownPriceProgress([{...base,source:{priceReadCheckedAt:'2026-12-05T00:59:59Z'}}],items,at).status,'waiting');
 assert.equal(selectedMarkdownPriceProgress([{...base,source:{priceReadCheckedAt:at}}],items,at).status,'ready');
 const failed=selectedMarkdownPriceProgress([{...base,eligible:false,source:{priceReadCheckedAt:at,priceReadError:'Mercari auth expired'}}],items,at);assert.equal(failed.status,'attention');assert.match(failed.message!,/Mercari auth/);
 assert.equal(selectedMarkdownPriceProgress([{...base,updatedAt:'v2'}],items,at).status,'changed');
 assert.equal(selectedMarkdownPriceProgress([],items,at).status,'changed');
});


test('mixed joined read generations compare each item against its own durable receipt',async()=>{
 const {selectedMarkdownPriceProgress}=await import('../app/inventory/(protected)/listings/markdownUi');
 const items=[{id:'one',updatedAt:'v1',requestedAt:'2026-12-05T01:00:00Z'},{id:'two',updatedAt:'v1',requestedAt:'2026-12-05T02:00:00Z'}];
 const rows=[{id:'one',updatedAt:'v1',eligible:true,source:{priceReadCheckedAt:'2026-12-05T01:01:00Z'}},{id:'two',updatedAt:'v1',eligible:true,source:{priceReadCheckedAt:'2026-12-05T02:01:00Z'}}];
 assert.equal(selectedMarkdownPriceProgress(rows,items,'2026-12-05T03:00:00Z').status,'ready');
});
