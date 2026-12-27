import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ambiguousSaleSplit,assertNoAmbiguousSaleSplit,verifySaleZaicoConsistency} from './saleSplitGuard';
import {harness} from '../../../scripts/verify-zaico-transition-runner';
import {localFields} from './mapping';
import {syncOneZaicoItem} from '../../inventory/zaicoSyncEngine';
import type {ZaicoSyncPort} from '../../inventory/zaicoSyncPorts';
const parent={id:'parent',sourceInventoryId:'63800902',name:'【在庫2】Bello select 木製 オブジェ',quantity:2,barcode:'original',categoryIds:['active']};
const fields={name:'Bello select 木製 オブジェ',quantity:1,barcode:'fresh-split-uuid',market:null,externalProductId:null};
test('a sale-like split with missing auction/price and fresh barcode holds on normalized parent title only',()=>{
 assert.deepEqual(ambiguousSaleSplit([parent],fields,'76814034',true).map(row=>row.id),['parent']);
 assert.throws(()=>assertNoAmbiguousSaleSplit([parent],fields,'76814034',true),/取込を保留/);
 assert.deepEqual(ambiguousSaleSplit([parent],fields,'76814034',false),[]);
});
test('another exact auction, market, title, same source and deleted inventory remain unrelated',()=>{
 for(const row of [{...parent,externalProductId:'g999'}, {...parent,market:'ベイス'}, {...parent,name:'Other'}, {...parent,sourceInventoryId:'76814034'}, {...parent,deletedAt:'now'}]){
  assert.deepEqual(ambiguousSaleSplit([row],{...fields,externalProductId:'g123',market:'ヤフオク'},'76814034',true),[]);
 }
});
test('unlinked incoming sale reads post-list inventory and holds the raced child and parent without creating',async()=>{
 const h=harness();h.control={...h.control,phase:'ACTIVE',initialCompletedAt:'2026-10-20T00:00:00Z'};
 h.rows.set(parent.id,{...parent,updatedAt:'2026-10-20T00:00:00Z'});
 h.remotes.set('63800902',{id:63800902,title:parent.name,quantity:'2',category:'販売中',unit:'個',state:'',place:'',etc:'',code:'original',optional_attributes:{},deleted:false});
 const list=h.port.api.list;
 h.port.api.list=async input=>{
  h.rows.set('sold',{...parent,id:'sold',sourceInventoryId:undefined,name:'【ヤフオク】【在庫1】Bello select 木製 オブジェ',quantity:1,customFields:JSON.stringify({__belloSale:{sourceInventoryId:parent.id},__belloYahooPayment:{state:'WAITING',auctionId:'g123'}}),updatedAt:'2026-10-20T00:00:00Z'});
  return list(input);
 };
 h.remotes.set('76814034',{id:76814034,title:fields.name,quantity:'1',category:'入金待ち',unit:'個',state:'',place:'',etc:'',code:fields.barcode,optional_attributes:{},deleted:false});
 await h.run();
 assert.equal(h.rows.size,2);assert.equal(h.states.get('remote-76814034')?.status,'ERROR');
 assert.deepEqual(h.states.get('remote-76814034')?.saleSplitHoldInventoryIds.sort(),['parent','sold']);
 assert.deepEqual(h.states.get('parent')?.saleSplitHolds,['76814034']);
 assert.deepEqual(h.states.get('sold')?.saleSplitHolds,['76814034']);
 assert.equal(verifySaleZaicoConsistency({source:h.rows.get('parent'),sold:h.rows.get('sold'),states:[h.states.get('parent')!,h.states.get('sold')!]}).status,'REVIEW');
 assert.equal(h.calls.filter(call=>['POST','DELETE'].includes(call.method)).length,0);
 assert.equal(h.rows.get('sold')?.sourceInventoryId,undefined);
 // An explicit provider tombstone resolves the orphan without retaining an
 // invisible permanent office hold. The sold page can then export normally.
 h.remotes.set('76814034',{...h.remotes.get('76814034')!,deleted:true});
 await h.tick();assert.deepEqual(h.states.get('parent')?.saleSplitHolds,[]);assert.deepEqual(h.states.get('sold')?.saleSplitHolds,[]);
});
test('incoming sale before automation fences its active parent, and unrelated purchases still export',async()=>{
 const h=harness();h.control={...h.control,phase:'ACTIVE',initialCompletedAt:'2026-10-20T00:00:00Z'};
 h.rows.set(parent.id,{...parent,updatedAt:'2026-10-20T00:00:00Z'});
 h.rows.set('purchase',{id:'purchase',name:'Unrelated new purchase',quantity:1,categoryIds:[],updatedAt:'2026-10-20T00:00:00Z'});
 h.remotes.set('63800902',{id:63800902,title:parent.name,quantity:'2',category:'販売中',unit:'個',state:'',place:'',etc:'',code:'original',optional_attributes:{},deleted:false});
 h.remotes.set('76814034',{id:76814034,title:fields.name,quantity:'1',category:'入金待ち',unit:'個',state:'',place:'',etc:'',code:fields.barcode,optional_attributes:{'⚫︎商品ID':'k1255859501'},deleted:false});
 await h.run();assert.equal(h.rows.size,2);assert.equal(h.states.get('remote-76814034')?.status,'ERROR');
 assert.equal(h.calls.filter(call=>call.method==='POST').length,1);assert.equal(h.rows.get('purchase')?.sourceInventoryId,'999');
});
test('post-sale verification distinguishes confirmed baseline, pending linkage and conflicting IDs',()=>{
 const source={...parent},sold={...parent,id:'sold',sourceInventoryId:'76814034',quantity:1};
 const states=[source,sold].map(row=>({inventoryId:row.id,sourceId:row.sourceInventoryId,status:'OK',remoteBase:localFields(row),localBase:localFields(row)}));
 assert.equal(verifySaleZaicoConsistency({source,sold,states}).status,'VERIFIED');
 assert.equal(verifySaleZaicoConsistency({source,sold:{...sold,sourceInventoryId:undefined},states}).status,'PENDING');
 assert.equal(verifySaleZaicoConsistency({source,sold:{...sold,sourceInventoryId:source.sourceInventoryId},states}).status,'REVIEW');
});
test('first-seen sale category still holds when resolve does not update the category master array',async()=>{
 for(const category of ['入金待ち','売り切れ']){
  const h=harness();h.control={...h.control,phase:'ACTIVE',initialCompletedAt:'2026-10-20T00:00:00Z'};
  h.rows.set(parent.id,{...parent,updatedAt:'2026-10-20T00:00:00Z'});
  const resolve=h.masters.resolve;
  h.masters.resolve=async(kind,name)=>kind==='Category'&&name===category?'fresh-category-not-in-cache':resolve(kind,name);
  h.remotes.set('63800902',{id:63800902,title:parent.name,quantity:'2',category:'販売中',unit:'個',state:'',place:'',etc:'',code:'original',optional_attributes:{},deleted:false});
  h.remotes.set('76814034',{id:76814034,title:fields.name,quantity:'1',category,unit:'個',state:'',place:'',etc:'',code:fields.barcode,optional_attributes:{},deleted:false});
  await h.run();assert.equal(h.masters.categories.some(item=>item.name===category),false);
  assert.equal(h.rows.size,1);assert.equal(h.states.get('remote-76814034')?.status,'ERROR');
  assert.deepEqual(h.states.get('remote-76814034')?.saleSplitHoldInventoryIds,['parent']);
 }
});
test('post-sale verification treats multiselect category ordering as equal',()=>{
 const source={...parent,categoryIds:['z','a']},sold={...parent,id:'sold',sourceInventoryId:'76814034',categoryIds:['unpaid','sold'],quantity:1};
 const states=[source,sold].map(row=>({inventoryId:row.id,sourceId:row.sourceInventoryId,status:'OK',remoteBase:localFields(row),localBase:localFields(row)}));
 assert.equal(verifySaleZaicoConsistency({source,sold,states}).status,'VERIFIED');
});
test('reverse office hold is durable before an orphan state write can fail',async()=>{
 const h=harness();h.control={...h.control,phase:'ACTIVE',initialCompletedAt:'2026-10-20T00:00:00Z'};
 h.rows.set(parent.id,{...parent,updatedAt:'2026-10-20T00:00:00Z'});
 h.remotes.set('76814034',{id:76814034,title:fields.name,quantity:'1',category:'入金待ち',unit:'個',state:'',place:'',etc:'',code:fields.barcode,optional_attributes:{},deleted:false});
 const save=h.port.saveState;h.port.saveState=async row=>{if(row.inventoryId==='remote-76814034')throw Error('orphan state write failed');return save(row);};
 await assert.rejects(h.run(),/orphan state write failed/);
 assert.deepEqual(h.states.get('parent')?.saleSplitHolds,['76814034']);
 assert.equal(verifySaleZaicoConsistency({source:h.rows.get('parent'),sold:h.rows.get('parent'),states:[h.states.get('parent')!]}).status,'REVIEW');
});
test('legacy one-item/job import uses the same hold before claiming source, SKU, photos or writes',async()=>{
 let claims=0,reads=0;
 const port={findExistingBySourceId:async()=>null,saleImportInventories:async()=>{reads++;return [parent];},claimSourceLink:async()=>{claims++;throw Error('must not claim');}} as unknown as ZaicoSyncPort;
 const result=await syncOneZaicoItem({id:76814034,title:fields.name,quantity:'1',category:'入金待ち',unit:'個',place:'',state:'',etc:'',code:fields.barcode,optional_attributes:[]},'test',undefined,port);
 assert.equal(result.status,'failed');assert.match(result.error??'',/取込を保留/);assert.equal(reads,1);assert.equal(claims,0);
});
