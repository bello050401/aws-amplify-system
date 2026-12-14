import test from 'node:test';
import assert from 'node:assert/strict';
import {validateTurnoverPolicy} from './turnover-backtest.js';
import {compareTurnoverDecisions,estimateWholesaleReceipt} from './turnover-engine.js';
import {analyzeMarkdown} from './turnover-markdown.js';

const lot=(id,buy,start,end,price=180)=>({id,name:'チェア',category:'ダイニングチェア',quantity:1,
  purchaseCost:100,purchaseDate:buy,saleStartDate:start,saleEndDate:end,saleDate:end,status:end?'sold':'stock',
  channel:end?'retail':'unknown',salePrice:end?price:null,fee:0,shipping:0,maintenance:0});
const cfg={initialCash:0,targetInventory:100,warehouseSpaces:1,monthlyPurchaseLimit:5,monthlyMaintenanceLimit:5,
  monthlySalesLimit:5,retailShipping:0,retailFeeRate:0,monthlyFixedRent:0,monthlyOtherSga:0,maintenancePerUnit:0};
const sample=[
  lot('a','2022-04-01','2022-12-01',null),
  lot('b','2023-02-10','2023-02-11','2023-02-20'),
  lot('c','2024-02-10','2024-02-11','2024-02-20'),
];
test('three months with one chair gives 9,000 for waiting and 18,000 for replacing',()=>{
  const category='ダイニングチェア';
  const months=Array.from({length:12},(_,i)=>({atRisk:100,retailProbability:i===6?.3:i===2?.6:0,wholesaleProbability:0,unknownProbability:0}));
  const group={key:category,category,months,purchasedUnits:100,retailSoldUnits:60,meanCost:30000,meanRetailPrice:60000,
    meanRetailFee:0,meanRetailShipping:0,meanMaintenance:0,monthlyStorage:0,space:1};
  const stock=[{id:'chair',category,name:'椅子',groupKey:category,saleAgeMonths:4,ageMonths:4,quantity:1,purchaseCost:30000,currentPrice:60000}];
  const settings={...cfg,targetInventory:30000,monthlyPurchaseLimit:1,monthlyMaintenanceLimit:1,monthlySalesLimit:10,
    retailSettlementDays:0,wholesaleSettlementDays:0,monthlyLossRate:0,procurementDays:0,preparationDays:0};
  const three=compareTurnoverDecisions({groups:[group],bands:[],stock},settings)[0].comparisons.find(c=>c.months===3);
  assert.ok(Math.abs(three.holdExpected-9000)<0.01);assert.ok(Math.abs(three.replacementExpected-18000)<0.01);
  assert.ok(Math.abs(three.delta-9000)<0.01);
});
test('trade recovery can be a cash payment and a sensitivity case can override observed proceeds',()=>{
  const settings={wholesaleCostRatio:1,wholesaleFeeRate:0.1,wholesaleTransport:150};
  assert.equal(estimateWholesaleReceipt(null,100,settings).net,-60);
  assert.equal(estimateWholesaleReceipt({grossCostRatio:.7,netCostRatio:-.2},100,settings).net,-20);
  assert.equal(estimateWholesaleReceipt({netCostRatio:.9},100,{...settings,recoverySource:'assumed'}).net,-60);
});
test('deadline learned in one year is frozen in a nonoverlapping year, with equal initial capacity',()=>{
  const v=validateTurnoverPolicy(sample,cfg,'2025-01-27');
  assert.equal(v.status,'ok');
  assert.deepEqual([v.trainStart,v.cutoff,v.end],['2023-01-01','2024-01-01','2024-12-31']);
  assert.equal(v.threshold,1);assert.equal(v.train.baseline.contribution,0);
  assert.equal(v.train.selected.adjustedOperatingProfit,80);assert.equal(v.test.selected.contribution,80);
  const later=structuredClone(sample);later[2].salePrice=8;
  const changed=validateTurnoverPolicy(later,cfg,'2025-01-27');
  assert.deepEqual(changed.train,v.train);assert.equal(changed.threshold,v.threshold);
  assert.equal(changed.test.selected.contribution,-92);
});
test('using available extra capacity makes voluntary liquidation redundant at the training margin',()=>{
  const v=validateTurnoverPolicy(sample,{...cfg,targetInventory:200,initialCash:100,warehouseSpaces:2},'2025-01-27');
  assert.equal(v.threshold,null);assert.equal(v.train.baseline.boughtUnits,1);
  assert.equal(v.train.baseline.adjustedContribution,80);
});
test('later accounting statements cannot choose the historic deadline or fund purchases',()=>{
  const future={period:'2024-12',observedOn:'2025-01-02',values:{monthlyFixedRent:30000}};
  const a=validateTurnoverPolicy(sample,{...cfg,monthlyFixedRent:30000},'2025-01-27',future);
  const b=validateTurnoverPolicy(sample,{...cfg,monthlyFixedRent:99999},'2025-01-27',future);
  assert.deepEqual(a.train,b.train);assert.deepEqual(a.test,b.test);
  assert.equal(a.train.selected.operatingProfit,null);assert.equal(a.train.selected.contribution,80);
});
test('missing listing date cannot trigger a disposal deadline; delayed proceeds cannot buy yesterday’s opportunity',()=>{
  const missing=structuredClone(sample);missing[0].saleStartDate=null;
  assert.equal(validateTurnoverPolicy(missing,cfg,'2025-01-27').threshold,null);
  assert.equal(validateTurnoverPolicy(sample,{...cfg,wholesaleSettlementDays:60},'2025-01-27').threshold,null);
  assert.equal(validateTurnoverPolicy([],{...cfg},'2025-01-27').status,'unavailable');
});
test('at equal listing age markdown cohorts exclude future changes and incomplete follow-up',()=>{
  const records=[lot('a','2024-01-10','2024-01-31','2024-03-20'),lot('b','2024-01-10','2024-01-31',null),
    lot('c','2024-05-01','2024-05-01',null),lot('d','2024-01-10','2024-01-31','2024-02-01')];
  const events=[{id:'a',date:'2024-02-29'},{id:'b',date:'2024-03-10'},{id:'a',date:'2024-03-29'}];
  const v=analyzeMarkdown(records,{status:'ok',linkedIds:records.map(r=>r.id),events},'2024-06-01');
  assert.equal(v.events,2);assert.equal(v.linkedItems,4);
  assert.deepEqual(v.months[0],{month:1,reduced:{total:1,sold:1},noRecorded:{total:1,sold:0}});
  assert.deepEqual(v.months[1].reduced,{total:1,sold:0});
  assert.equal(analyzeMarkdown([],undefined,'2024-06-01').status,'unavailable');
});
