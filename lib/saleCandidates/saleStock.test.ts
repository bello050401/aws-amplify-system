import test from 'node:test';
import assert from 'node:assert/strict';
import {onlyEmptyOutbound,aggregateSaleStock} from './saleStock';
const masters=[{id:'sale',name:'販売中'},{id:'waiting',name:'出品待ち'},{id:'sold',name:'売り切れ'}];
const row=(id:string,quantity=2,patch:Record<string,unknown>={})=>({id,name:'商品',barcode:'barcode',unit:'脚',quantity,updatedAt:'v1',categoryIds:['sale'],...patch});
const split=(sourceInventoryId:string)=>({__belloStockSplit:{sourceInventoryId}});
test('stable split ancestry sums locations despite staff title changes, and deduplicates records',()=>{
 const source=row('source',5),child=row('child',3,{name:'【配送依頼】別の表記',locationId:'other',customFields:split('source')}),nested=row('nested',2,{customFields:split('child')});
 const result=aggregateSaleStock(source,1,[source,child,child,nested],masters);
 assert.equal(result.quantity,6);assert.equal(result.members.length,3);
 assert.equal(result.fingerprint,aggregateSaleStock(source,1,[nested,child,source],masters).fingerprint);
 assert.equal(result.fingerprint,aggregateSaleStock({...source,updatedAt:'payment-v2'},1,[child,nested],masters).fingerprint);
 assert.notEqual(result.fingerprint,aggregateSaleStock(source,1,[{...child,updatedAt:'v2'},nested],masters).fingerprint);
});
test('barcode/title alone do not create membership; an explicit different EC product excludes a split',()=>{
 const source=row('source'),other=row('other',7),child=row('child',3,{customFields:split('source')});
 assert.equal(aggregateSaleStock(source,1,[other,child],masters,{source:['PRODUCT:one'],child:['PRODUCT:two']}).quantity,1);
 assert.equal(aggregateSaleStock(source,1,[other],masters).quantity,1);
 assert.equal(aggregateSaleStock(source,1,[other],masters,{source:['PRODUCT:one'],other:['PRODUCT:one']}).quantity,8);
});
test('sold/deleted/merged/reserved/unpaid/wholesale and non-selling stock is never offered',()=>{
 for(const patch of [{saleEndDate:'today'},{deletedAt:'today'},{isDeleted:true},{listingPartition:'MERGED'},{outboundBatchId:'batch'},{outboundArrivalBatchId:'batch'},{categoryIds:['sold']},{categoryIds:[]},{customFields:{...split('source'),__belloWholesaleOnly:true}},{customFields:{...split('source'),__belloYahooPayment:{state:'WAITING'}}}]){
  const result=aggregateSaleStock(row('source'),0,[row('child',3,{customFields:split('source'),...patch})],masters);assert.equal(result.quantity,0,JSON.stringify(patch));
 }
});
test('different condition, unknown quantity, overflow and cyclic ancestry fail closed',()=>{
 for(const patch of [{damageNotes:'脚キャップ欠品'},{unit:'組'},{quantity:null},{quantity:-1},{quantity:1.5},{updatedAt:null}])assert.throws(()=>aggregateSaleStock(row('source'),1,[row('child',3,{customFields:split('source'),...patch})],masters));
 assert.throws(()=>aggregateSaleStock(row('source'),2147483647,[row('child',1,{customFields:split('source')})],masters));
 assert.throws(()=>aggregateSaleStock(row('source',2,{customFields:split('child')}),1,[row('child',1,{customFields:split('source')})],masters));
});

test('same parent with additional channels remains shared; only mutually exclusive identities conflict',()=>{
 const source=row('source'),child=row('child',3,{customFields:split('source')});
 assert.equal(aggregateSaleStock(source,1,[child],masters,{source:['PRODUCT:p','CHANNEL:BASE:base1'],child:['PRODUCT:p','CHANNEL:MERCARI_SHOPS:shops1']}).quantity,4);
 assert.equal(aggregateSaleStock(source,1,[child],masters,{source:['PRODUCT:p','CHANNEL:BASE:base1'],child:['PRODUCT:p','CHANNEL:BASE:base2']}).quantity,1);
});
test('a mixed non-selling status vetoes sale classification',()=>{
 for(const name of ['発送済み','発送完了','破棄','廃棄','無償提供','保留','取り置き','入金待ち','売約済み','出庫予定','到着確認待ち','補修待ち']){
  const categories=[...masters,{id:'hold',name}],child=row('child',3,{categoryIds:['sale','hold'],customFields:split('source')});
  assert.equal(aggregateSaleStock(row('source'),1,[child],categories).quantity,1,name);
 }
});

test('unavailable source remainder is held instead of becoming a false zero-stock STOP',()=>{
 for(const name of ['発送済み','発送完了','保留','破棄','無償提供']){
  const cats=[...masters,{id:'hold',name}];assert.throws(()=>aggregateSaleStock(row('source',2,{categoryIds:['sale','hold']}),2,[],cats),/0に読み替えず/);
 }
 for(const patch of [{outboundBatchId:'batch'},{saleEndDate:'today'},{categoryIds:[]}])assert.throws(()=>aggregateSaleStock(row('source',2,patch),2,[],masters),/0に読み替えず/);
 const paid=[...masters,{id:'unpaid',name:'入金待ち'}],reserved=row('source',5,{categoryIds:['unpaid'],customFields:{__belloYahooPayment:{state:'WAITING',quantityDeferred:true}}});
 const snapshot=aggregateSaleStock(reserved,3,[],paid);assert.equal(snapshot.quantity,3);assert.equal(snapshot.members.find(m=>m.id==='source')?.quantity,3);
 assert.equal(aggregateSaleStock(row('source',2,{categoryIds:['sold'],saleEndDate:'confirmed-sale'}),0,[],masters).quantity,0);
});

test('only a single current absent-to-null outbound edit qualifies for revalidation',()=>{
 const change={field:'customFields.outboundName',kind:'value',before:{present:false},after:{present:true,value:null}};
 const entry={at:'v2',source:'在庫編集',changes:[change]};
 const h={cursor:1,entries:[entry]};
 assert.ok(onlyEmptyOutbound(h,'v2'));
 assert.ok(!onlyEmptyOutbound(h,'v1'));
 for(const changes of [[change,change],[{...change,field:'quantity'}],[{...change,after:{present:true,value:'出庫'}}]])assert.ok(!onlyEmptyOutbound({...h,entries:[{...entry,changes}]},'v2'));
});

import {saleProductScope} from './search';
test('reserve rows are never sellable even with stale active category or shared listing',()=>{
 for(const name of ['複数在庫 未出品','在庫複数未出品']){
  const all=[...masters,{id:'reserve',name}],other=row('other',3,{categoryIds:['sale','reserve']});
  assert.equal(saleProductScope(all).label(other),null);
  assert.equal(aggregateSaleStock(row('s'),0,[other],all,{s:['PRODUCT:p'],other:['PRODUCT:p']}).quantity,0);
 }
});
