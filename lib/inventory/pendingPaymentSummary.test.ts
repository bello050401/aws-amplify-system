import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {salesIncludingPending,buildPendingPaymentSummary,validPendingPaymentSummary} from './pendingPaymentSummary';
import {buildInventoryValue} from './inventoryValue';
import {buildAnalysis} from './analysis/aggregate';
import {ANALYSIS_INVENTORY_PROJECTION,makeAnalysisManifest} from './analysis/publicationFormat';

const categories=[{id:'pending',name:'入金待ち'},{id:'duplicate-master',name:' 入金待ち '},{id:'sold',name:'売り切れ'},{id:'alias',name:'未入金'},{id:'selling',name:'販売中'}];
const now='2026-12-15T00:00:00.000Z';
const rows=[
  {id:'old',categoryId:'pending',saleEndDate:'2025-01-01',salePrice:100,quantity:4,purchasePrice:900},
  {id:'undated',categoryIds:['sold','pending','duplicate-master'],salePrice:200,quantity:0},
  {id:'future',categoryId:'pending',saleEndDate:'2027-01-01',salePrice:300,quantity:2},
  {id:'reserved',categoryId:'pending',salePrice:400,customFields:{__belloYahooPayment:{state:'WAITING',quantityDeferred:true,request:{salePrice:9999}}}},
  {id:'zero',categoryId:'pending',salePrice:0},
  {id:'missing',categoryId:'pending'},
  {id:'invalid',categoryId:'pending',salePrice:-20},
  {id:'deleted',categoryId:'pending',salePrice:100000,deletedAt:now},
  {id:'merged',categoryId:'pending',salePrice:100000,listingPartition:'MERGED'},
  {id:'other',categoryId:'alias',salePrice:100000},
  {id:'cleared',categoryId:'pending',categoryIds:[],salePrice:100000},
];
const expected={count:7,totalSales:1000,unknownPriceCount:2};

test('current unpaid category uses registered sale price once across all dates and quantities',()=>{
  assert.deepEqual(buildPendingPaymentSummary(rows,categories),expected);
  assert.deepEqual(buildPendingPaymentSummary([],categories),{count:0,totalSales:0,unknownPriceCount:0});
  assert.equal(buildPendingPaymentSummary(rows,[{id:'alias',name:'未入金'}]),null,'missing exact master is unavailable');
});

test('missing, malformed and unsafe values cannot become a complete zero total',()=>{
  for(const salePrice of [undefined,null,NaN,Infinity,-1,0.5,Number.MAX_SAFE_INTEGER+1])
    assert.deepEqual(buildPendingPaymentSummary([{categoryId:'pending',salePrice}],categories),{count:1,totalSales:0,unknownPriceCount:1});
  assert.equal(buildPendingPaymentSummary([{categoryId:'pending',salePrice:Number.MAX_SAFE_INTEGER},{categoryId:'pending',salePrice:1}],categories),null);
  assert.equal(validPendingPaymentSummary(expected),true);
  for(const value of [undefined,null,{}, {...expected,unknownPriceCount:8},{...expected,totalSales:NaN},{count:0,totalSales:10,unknownPriceCount:0}])
    assert.equal(validPendingPaymentSummary(value),false);
});

test('existing aggregate publication carries the metric without new source reads or changing inventory totals',()=>{
  const value=buildInventoryValue(rows,categories,now);
  assert.deepEqual(value.pendingPaymentSummary,expected);
  assert.equal(value.total,0,'unpaid and sold rows remain excluded from inventory valuation');
  const analysis=buildAnalysis(rows,categories,[],now,now);
  assert.deepEqual(analysis.inventoryValue.pendingPaymentSummary,expected);
  assert.deepEqual(makeAnalysisManifest(analysis).manifest.header.inventoryValue.pendingPaymentSummary,expected);
  for(const field of ['salePrice','categoryId','categoryIds','deletedAt','listingPartition'])
    assert.ok(ANALYSIS_INVENTORY_PROJECTION.split(', ').includes(field),field+' must be captured');
  for(const path of ['amplify/functions/sales-aggregate-scheduler/handler.ts','scripts/rebuild-sales-aggregate.ts']){
    const source=readFileSync(path,'utf8');
    assert.match(source,/ProjectionExpression: ANALYSIS_INVENTORY_PROJECTION/);
    assert.match(source,/buildAnalysis\(rows, categories/);
    assert.match(source,/publishAnalysis\(ddb,/);
  }
});

test('forecast uses known unpaid amounts and distinguishes absent values from zero',()=>{
  const subtotal={count:3,totalSales:162232,unknownPriceCount:1};
  assert.equal(salesIncludingPending(2407020,subtotal),2569252);
  assert.equal(salesIncludingPending(100,{count:0,totalSales:0,unknownPriceCount:0}),100);
  assert.equal(salesIncludingPending(100,{count:1,totalSales:0,unknownPriceCount:1}),null);
  assert.equal(salesIncludingPending(100,null),null);
  assert.equal(salesIncludingPending(100,{...subtotal,totalSales:-1}),null);
  assert.equal(salesIncludingPending(Number.MAX_SAFE_INTEGER,subtotal),null);
});
