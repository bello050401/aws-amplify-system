import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const code=ts.transpileModule(readFileSync(new URL('./markdownServer.ts',import.meta.url),'utf8'),{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText;

test('first-time catalog loads and editors can refresh without changing prices',async()=>{
 let snapshot=null,refreshes=0;
 const exports={};
 const imports={
  'server-only':{},
  './wholesaleServer':{loadWholesale:async()=>({snapshotVersion:snapshot?.version??null,items:[],warnings:[],unlinkedCount:0})},
  './markdown':{MARKDOWN_CHANNELS:['YAHOO','BASE','MERCARI_SHOPS']},
  './markdownQueue':{markdownBindingContext:async()=>({manual:{snapshot},bindings:new Map(),unlinked:snapshot?[{productId:'123',title:'チェア',raw:'private'}]:[]}),MarkdownRequestRejected:Error,readMarkdownPriceCaches:async()=>new Map(),readMarkdownBusyInventory:async()=>new Set()},
  './econveni/manualSync':{readManualSync:async()=>({snapshot}),refreshManualSync:async()=>{refreshes++;snapshot={version:'v1',checkedAt:new Date().toISOString()};}},
  './markdownWake':{wakeMarkdown:async()=>{throw Error('No price jobs expected');}},
 };
 vm.runInNewContext(code,{exports,require:id=>{assert.ok(id in imports,id);return imports[id];}});
 assert.equal((await exports.loadMarkdown('ADMIN')).snapshotVersion,null);
 await assert.rejects(exports.refreshMarkdownCatalog('VIEWER'),/編集権限/);
 assert.equal(refreshes,0);
 await exports.refreshMarkdownCatalog('EDITOR');
 const updated=await exports.loadMarkdown('EDITOR');
 assert.equal(updated.snapshotVersion,'v1');
 assert.equal(JSON.stringify(updated.unlinked),JSON.stringify([{productId:'123',title:'チェア'}]));
 await exports.refreshMarkdownCatalog('EDITOR');
 assert.equal(refreshes,1);
});


test('stale catalog permits only bound public-link inspection; cache errors stay channel-specific and generation-bound',async()=>{
 const now=Date.now(),id='inventory-1',updatedAt=new Date(now-60*60000).toISOString();
 let snapshot={version:'v1',checkedAt:new Date(now-38*60000).toISOString(),products:[{productId:'product-1',channels:{MERCARI_SHOPS:{listingUrl:'https://mercari-shops.com/products/abcdefgh'}}}]};
 const bindings=[{channel:'YAHOO',productId:'product-1',listingId:'yahoo-id'},{channel:'BASE',productId:'product-1',listingId:'base-id'},{channel:'MERCARI_SHOPS',productId:'product-1',listingId:'abcdefgh'}];
 let cache={binding:'fp',checkedAt:new Date(now-1000).toISOString(),observations:{YAHOO:{price:10000},BASE:{price:11000}},error:'メルカリShopsのサーバー接続の再認証が必要です。',errorChannel:'MERCARI_SHOPS'},busy=new Set(),reads=0;
 const exports={},imports={
 'server-only':{},'./wholesaleServer':{loadWholesale:async()=>({snapshotVersion:'v1',items:[{id,updatedAt}],warnings:[]})},
 './markdown':{MARKDOWN_CHANNELS:['YAHOO','BASE','MERCARI_SHOPS'],mercariPublicListingUrl:(_id,url)=>url},
 './markdownQueue':{markdownBindingContext:async()=>({manual:{snapshot},bindings:new Map([[id,bindings]]),unlinked:[]}),MarkdownRequestRejected:Error,readMarkdownPriceCaches:async()=>new Map([[id,cache]]),readMarkdownBusyInventory:async()=>busy,markdownBindingFingerprint:()=> 'fp',requestMarkdownPriceRead:async()=>{reads++;}},
 './econveni/manualSync':{},'./markdownWake':{wakeMarkdown:async()=>{}},
 };
 vm.runInNewContext(code,{exports,require:id=>imports[id]});
 let row=(await exports.loadMarkdown('EDITOR')).items[0];
 assert.equal(row.eligible,false);assert.match(row.blockReason,/出品情報を更新/);assert.ok(row.mercariPublicUrl);assert.equal(reads,0);
 assert.equal(row.channels.YAHOO.reason,undefined);assert.equal(row.channels.BASE.reason,undefined);assert.match(row.channels.MERCARI_SHOPS.reason,/再認証/);
 snapshot={...snapshot,checkedAt:new Date(now-1000).toISOString()};
 cache={...cache,binding:'old-generation'};
 row=(await exports.loadMarkdown('EDITOR')).items[0];
 assert.equal(row.eligible,false);assert.doesNotMatch(row.blockReason,/再認証/);
 for(const channel of Object.values(row.channels)){assert.equal(channel.currentPrice,null);assert.doesNotMatch(channel.reason??'',/再認証/);}
 cache={...cache,binding:'fp',errorChannel:undefined,observations:{}};
 row=(await exports.loadMarkdown('EDITOR')).items[0];
 for(const channel of Object.values(row.channels))assert.doesNotMatch(channel.reason??'',/再認証/);
 cache=undefined;reads=0;await exports.loadMarkdown('EDITOR');assert.equal(reads,0,'opening a price table never queues external price reads');
 busy=new Set([id]);row=(await exports.loadMarkdown('EDITOR')).items[0];assert.equal(row.mercariPublicUrl,undefined);assert.equal(row.eligible,false);
});

test('explicit authenticated read checks role, bounded selection, stock generation, catalog and busy targets',async()=>{
 const id='inventory-1',other='inventory-2',updatedAt=new Date(Date.now()-60000).toISOString();
 const binding=[{channel:'YAHOO',productId:'product-1',listingId:'yahoo-id'}];
 let version='v1',checkedAt=new Date().toISOString(),busy=new Set(),changeBinding=false,contexts=0;
 const reads=[],exports={},imports={
 'server-only':{},'./wholesaleServer':{loadWholesale:async()=>({snapshotVersion:version,items:[{id,updatedAt},{id:other,updatedAt}],warnings:[]})},
 './markdown':{MARKDOWN_CHANNELS:['YAHOO','BASE','MERCARI_SHOPS'],mercariPublicListingUrl:()=>undefined},
 './markdownQueue':{markdownBindingContext:async()=>{contexts++;return {manual:{snapshot:{version,checkedAt,products:[]}},bindings:new Map([[id,changeBinding&&contexts>=3?[{...binding[0],productId:'changed'}]:binding],[other,binding]]),unlinked:[]};},MarkdownRequestRejected:Error,readMarkdownPriceCaches:async()=>new Map(),readMarkdownBusyInventory:async()=>busy,markdownBindingFingerprint:JSON.stringify,requestMarkdownPriceRead:async(...args)=>{reads.push(args);return {kind:'queued',requestedAt:new Date().toISOString()};}},
 './econveni/manualSync':{},
 };
 vm.runInNewContext(code,{exports,require:id=>imports[id]});
 const request={snapshotVersion:'v1',items:[{id,expectedUpdatedAt:updatedAt}]};
 const reject=async(role,r=request)=>{await assert.rejects(exports.requestSelectedMarkdownPrices(role,r));assert.equal(reads.length,0);};
 await reject('VIEWER');await reject('EDITOR',{...request,items:[]});await reject('EDITOR',{...request,items:Array(51).fill(request.items[0])});await reject('EDITOR',{...request,items:[request.items[0],request.items[0]]});
 await reject('EDITOR',{...request,items:[{id,expectedUpdatedAt:new Date().toISOString()}]});await reject('EDITOR',{...request,snapshotVersion:'old'});
 checkedAt=new Date(Date.now()-31*60000).toISOString();await reject('EDITOR');
 checkedAt=new Date(Date.now()+60000).toISOString();await reject('EDITOR');
 checkedAt=new Date().toISOString();busy=new Set([id]);await reject('EDITOR');busy=new Set();
 changeBinding=true;contexts=0;await reject('EDITOR');changeBinding=false;
 await exports.loadMarkdown('EDITOR');assert.equal(reads.length,0);
 await exports.requestSelectedMarkdownPrices('EDITOR',request);assert.equal(reads.length,1);assert.equal(reads[0][0],id);assert.deepEqual(reads[0][1],binding);
 const rows=(await exports.loadMarkdown('EDITOR')).items;assert.equal(rows[0].eligible,false);assert.equal(rows[0].priceReadEligible,true);assert.equal(reads.some(([target])=>target===other),false);
 imports['./markdownQueue'].requestMarkdownPriceRead=async()=>({kind:'blocked'});await assert.rejects(exports.requestSelectedMarkdownPrices('EDITOR',request),/完了待ち/);
});


test('catalog refresh is explicit and revalidated before selection; old channel evidence stays reference-only',async()=>{
 const now=Date.now(),id='inventory-1',updatedAt=new Date(now-3600000).toISOString(),binding=[{channel:'YAHOO',productId:'p1',listingId:'y1'},{channel:'BASE',productId:'p1',listingId:'b1'},{channel:'MERCARI_SHOPS',productId:'p1',listingId:'abcdefgh'}];
 let snapshot={version:'old',checkedAt:new Date(now-40*60000).toISOString(),products:[]},refreshes=0,reads=0;
 let cache={binding:JSON.stringify(binding),checkedAt:new Date(now-20*60000).toISOString(),observations:{YAHOO:{price:10000},BASE:{price:12000}},errorChannel:'MERCARI_SHOPS',error:'メルカリShopsのサーバー接続期限が切れています。設定で再認証してください。'};
 const exports={},imports={'server-only':{},'./markdown':{MARKDOWN_CHANNELS:['YAHOO','BASE','MERCARI_SHOPS'],mercariPublicListingUrl:()=>undefined},'./wholesaleServer':{loadWholesale:async()=>({snapshotVersion:snapshot.version,items:[{id,updatedAt}],warnings:[]})},'./markdownQueue':{markdownBindingContext:async()=>({manual:{snapshot},bindings:new Map([[id,binding]]),unlinked:[]}),MarkdownRequestRejected:Error,readMarkdownPriceCaches:async()=>new Map([[id,cache]]),readMarkdownBusyInventory:async()=>new Set(),markdownBindingFingerprint:JSON.stringify,requestMarkdownPriceRead:async()=>{reads++;return {kind:'queued',requestedAt:new Date().toISOString()};}},'./econveni/manualSync':{readManualSync:async()=>({snapshot}),refreshManualSync:async()=>{refreshes++;snapshot={...snapshot,version:'new',checkedAt:new Date().toISOString()}}}};
 vm.runInNewContext(code,{exports,require:id=>imports[id]});
 let data=await exports.loadMarkdown('EDITOR');assert.equal(data.catalogStale,true);assert.equal(refreshes,0);assert.equal(reads,0);assert.equal(data.items[0].channels.YAHOO.currentPrice,null);assert.equal(data.items[0].channels.YAHOO.lastObservedPrice,10000);assert.equal(data.items[0].channels.BASE.lastObservedPrice,12000);assert.match(data.items[0].channels.MERCARI_SHOPS.reason,/前回の確認.*再認証/);assert.equal(data.items[0].eligible,false);
 const request={snapshotVersion:'old',items:[{id,expectedUpdatedAt:updatedAt}]};await assert.rejects(exports.requestSelectedMarkdownPrices('EDITOR',request));assert.equal(reads,0);
 await exports.refreshMarkdownCatalog('EDITOR');data=await exports.loadMarkdown('EDITOR');assert.equal(refreshes,1);assert.equal(data.catalogStale,false);assert.equal(data.items[0].priceReadEligible,true);assert.equal(data.items[0].eligible,false);
 await assert.rejects(exports.requestSelectedMarkdownPrices('EDITOR',request));assert.equal(reads,0);
 const receipt=await exports.requestSelectedMarkdownPrices('EDITOR',{...request,snapshotVersion:'new'});assert.equal(reads,1);assert.ok(Number.isFinite(Date.parse(receipt.requestedAt)));
 cache={...cache,binding:'different'};data=await exports.loadMarkdown('EDITOR');assert.equal(data.items[0].channels.YAHOO.lastObservedPrice,undefined);assert.equal(data.items[0].priceReadCheckedAt,null);assert.equal(data.items[0].priceReadError,undefined);
});
