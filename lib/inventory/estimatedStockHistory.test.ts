import assert from 'node:assert/strict';
import test from 'node:test';
import {estimateStockHistory} from './estimatedStockHistory';
import {inventoryTrendValue} from './salesInventoryTrend';
import {quarterAverages,trendInventoryLabel} from './salesTrendPeriods';
import {salesChart} from './salesChart';
import type {InventoryValue} from './inventoryValue';
const masters=new Map([['sold','発送完了'],['supplies','事務所備品'],['selling','販売中']]);
const now=new Date('2026-12-15T12:00:00.000Z');
test('historical month ends use remaining cost plus sold slices once; no projection of current category',()=>{
  const row={id:'1',transactionDate:'2022-12-03',saleStartDate:'2023-02-01',quantity:2,purchasePrice:100,categoryId:'selling'};
  const history=estimateStockHistory([row,
    {...row,id:'2',saleEndDate:'2023-03-31',categoryId:'sold',quantity:0,purchasePrice:300},
    {...row,id:'3',categoryId:'supplies'},{...row,id:'4',deletedAt:'2023-04-01'},
    {...row,id:'5',listingPartition:'MERGED'}],masters,'2023-04-03');
  assert.deepEqual(history,{'2023-01':{total:500},'2023-02':{total:500,selling:500},'2023-03':{total:200,selling:200}});
});
test('snapshot and report outrank estimates; failures never become estimates',async()=>{
  const estimate={total:111,selling:70};
  const saved={total:300,groups:[{key:'selling',amount:0}],month:'2023-03',asOf:'2023-03-31T14:59:59Z'} as InventoryValue;
  const result=await inventoryTrendValue('2023-03',async()=>({status:'ok',value:saved}),now,estimate);
  assert.equal(result.selling,0);assert.equal(result.total,300);
  const historic=await inventoryTrendValue('2023-03',async()=>({status:'missing'}),now,estimate);
  assert.equal(historic.selling,70);assert.equal(historic.estimated,true);
  const report=await inventoryTrendValue('2026-01',async()=>({status:'missing'}),now,estimate);
  assert.equal(report.total,6711234);assert.equal(report.sellingEstimated,true);
  assert.equal((await inventoryTrendValue('2023-03',async()=>({status:'error'}),now,estimate)).status,'error');
  assert.equal((await inventoryTrendValue('2026-12',async()=>({status:'missing'}),now,estimate)).status,'missing');
});
test('six and twelve month calendar averages keep real zeros and independent coverage',()=>{
  const points=Array.from({length:12},(_,i)=>({year:2024,month:i+1,status:'ok' as const,totalSales:200*i,totalGrossProfit:20*i,
    inventory:{status:'ok' as const,total:200+i*2,selling:i===1?undefined:i*10,sellingEstimated:true}}));
  const halves=quarterAverages(points,undefined,undefined,6);
  assert.equal(halves.length,2);assert.equal(halves[0].totalSales,500);
  assert.equal(halves[0].inventory?.selling,28);assert.equal(halves[1].inventory?.selling,85);
  assert.match(trendInventoryLabel(halves[0]),/販売中 ¥28（5か月分）推計/);
  const [annual]=quarterAverages(points,undefined,undefined,12);
  assert.equal(annual.inventory?.total,211);assert.equal(annual.totalGrossProfit,110);
  assert.equal(annual.inventory?.selling,59);
  assert.equal(salesChart([{...annual,inventory:{status:'ok',total:25,selling:90}}]).inventoryMax,90);
  assert.equal((salesChart(points).sellingPath.match(/M /g)||[]).length,2);
});
