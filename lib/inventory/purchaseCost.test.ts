import assert from 'node:assert/strict';
import {test} from 'node:test';
import {extendPurchaseCost,purchaseCostLabel} from './purchaseCost';
import {withHumanEdits} from './humanEdits';
import {mergeZaicoUpdate} from './zaicoSyncMerge';
import {wholesaleFact} from './analysis/wholesale';

const metadata=extendPurchaseCost(13200,2).metadata;
test('new sale totals override both older wholesale unit bases',()=>{
 const row={id:'sold',market:'リステージ業者間',purchasePrice:26400,salePrice:30000,quantity:2,
  customFields:{__belloPurchaseCost:metadata,__belloWholesaleAmounts:{version:1,costBasis:'unit',saleBasis:'unit',soldQuantity:2}}};
 assert.deepEqual(wholesaleFact(row),{market:row.market,sales:30000,cost:26400});
});

test('inventory editor preserves sold total metadata and flags the actual total edit',()=>{
 const source={purchasePrice:26400},custom={__belloPurchaseCost:metadata,publicMemo:'keep'};
 const edited=withHumanEdits(source,{purchasePrice:25000},custom,{publicMemo:'keep'});
 assert.deepEqual(edited.__belloPurchaseCost,metadata);
 assert.ok((edited.__belloEditedFields as string[]).includes('purchasePrice'));
 assert.equal(wholesaleFact({id:'sold',purchasePrice:25000,salePrice:30000,market:'リステージ業者間',customFields:edited})!.cost,25000);
});


test('ZAICO sync preserves metadata and existing field conflict behavior, including source corrections',()=>{
 const customFields={__belloPurchaseCost:metadata,__belloEditedFields:['purchasePrice']};
 const bello={purchasePrice:26400,customFields,extendedFields:{}};
 const conflict=mergeZaicoUpdate({isNewRecord:false,snapshotJson:null,bello,zaico:{purchasePrice:13200,customFields:{},extendedFields:{}}});
 assert.equal(conflict.updates.purchasePrice,undefined);assert.ok(conflict.conflicts.some(c=>c.field==='purchasePrice'));
 const acknowledged=mergeZaicoUpdate({isNewRecord:false,snapshotJson:null,bello,zaico:{purchasePrice:26400,customFields:{},extendedFields:{}}});
 for(const price of [13200,0,27000])for(const mode of ['MERGE','ZAICO_BASELINE'] as const){
  const next=mergeZaicoUpdate({mode,isNewRecord:false,snapshotJson:acknowledged.nextSnapshotJson,bello:{...bello,customFields:acknowledged.customFields},zaico:{purchasePrice:price,customFields:{},extendedFields:{}}});
  assert.equal(next.updates.purchasePrice,price);assert.deepEqual(next.customFields.__belloPurchaseCost,metadata);
 }
});

test('only future explicit legacy sold price edits update corresponding wholesale basis',()=>{
 const source={saleEndDate:'2026-12-05',purchasePrice:66000,salePrice:21533};
 const custom={__belloWholesaleAmounts:{version:1,costBasis:'unit',saleBasis:'unit',soldQuantity:5},__belloEditedFields:['salePrice']};
 const unchanged=withHumanEdits(source,{name:'note edit'},custom,{});assert.deepEqual(unchanged.__belloWholesaleAmounts,custom.__belloWholesaleAmounts);
 const cost=withHumanEdits(source,{purchasePrice:65000},custom,{});assert.deepEqual(cost.__belloWholesaleAmounts,{...custom.__belloWholesaleAmounts,costBasis:'total'});assert.equal(cost.__belloPurchaseCost,undefined);
 const sale=withHumanEdits(source,{salePrice:21000},custom,{});assert.deepEqual(sale.__belloWholesaleAmounts,{...custom.__belloWholesaleAmounts,saleBasis:'total'});
 const stock=withHumanEdits({...source,saleEndDate:null},{purchasePrice:13000},custom,{});assert.deepEqual(stock.__belloWholesaleAmounts,custom.__belloWholesaleAmounts);
});

test('cost labels distinguish partial unpaid total from unsold and full deferred unit costs',()=>{
 assert.equal(purchaseCostLabel({saleEndDate:null,customFields:{__belloPurchaseCost:metadata}}),'仕入総額（売却数量分）');
 assert.equal(purchaseCostLabel({saleEndDate:null,customFields:{__belloYahooPayment:{quantityDeferred:true,state:'WAITING'}}}),'仕入単価（1点あたり）');
 assert.equal(purchaseCostLabel({saleEndDate:'2026-12-05'}),'仕入総額（売却数量分）');
 assert.equal(purchaseCostLabel({}),'仕入単価（1点あたり）');
});
