import assert from 'node:assert/strict';
import {buildDisposalSummary,disposalSummaryLabel,validDisposalSummary} from '../lib/inventory/disposalSummary';
import {buildInventoryValue} from '../lib/inventory/inventoryValue';
import {buildMonthlyAggregates} from '../lib/inventory/salesAggregate';
const categories=[{id:'d',name:'破棄'},{id:'w',name:'廃棄'},{id:'s',name:'販売中'}];
const rows=[
  {id:'unknown',categoryId:'d',purchasePrice:100},
  {id:'zero',categoryId:'d',quantity:0,purchasePrice:500},
  {id:'multi',categoryIds:['d','w','s'],quantity:3,purchasePrice:200,saleEndDate:'2026-11-01',salePrice:900},
  {id:'price',categoryId:'w',quantity:2},
  {id:'deleted',categoryId:'d',quantity:9,purchasePrice:999,deletedAt:'2026-12-01'},
  {id:'active',categoryId:'s',quantity:1,purchasePrice:400},
];
const expected={count:4,registeredCost:600,unknownQuantityCount:1,unknownCostCount:1};
assert.deepEqual(buildDisposalSummary(rows,categories),expected);
assert.equal(disposalSummaryLabel(expected),'現在の破棄商品 4件｜登録数量分の原価 600円（数量不明1件・単価不明1件）');
assert.match(disposalSummaryLabel(null),/未集計/);
assert.equal(validDisposalSummary({}),false);
assert.equal(validDisposalSummary({...expected,unknownQuantityCount:5}),false);
assert.deepEqual(buildDisposalSummary([],categories),{count:0,registeredCost:0,unknownQuantityCount:0,unknownCostCount:0});
const value=buildInventoryValue(rows,categories,'2026-12-05T00:00:00.000Z');
assert.deepEqual(value.disposalSummary,expected);
assert.equal(value.total,400);
assert.equal(value.count,1);
const sales=rows.map(r=>({...r,displayId:r.id,sku:r.id,name:r.id,saleEndDate:r.saleEndDate??null,salePrice:r.salePrice??null,purchasePrice:r.purchasePrice??null,shippingCost:null}));
assert.deepEqual(buildMonthlyAggregates(sales),[{yearMonth:'2026-11',count:1,totalSales:900,totalPurchase:200,totalShipping:0,totalCost:200,totalProfit:700}]);
assert.equal(buildDisposalSummary([{id:'overflow',categoryId:'d',quantity:Number.MAX_SAFE_INTEGER,purchasePrice:2}],categories),null);
const cumulative=[{id:'large1',categoryId:'d',quantity:1,purchasePrice:Number.MAX_SAFE_INTEGER},{id:'large2',categoryId:'d',quantity:1,purchasePrice:1}];
assert.equal(buildInventoryValue(cumulative,categories,'2026-12-05T00:00:00.000Z').disposalSummary,null);
console.log('PASS disposal reference: unknown/zero/quantity/unit price, category overlap/deletion, unchanged sales and valuation totals');
