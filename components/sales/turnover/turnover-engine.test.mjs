import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateTurnoverPolicy,compareTurnoverDecisions,estimateWholesaleReceipt} from './turnover-engine.js';
const close=(a,b,tolerance=1e-6)=>assert.ok(Math.abs(a-b)<tolerance,`${a} != ${b}`);
function fixture(probability=.3){
 const group={key:'chair',category:'chair',space:1,monthlyStorage:100,meanCost:10000,meanRetailPrice:30000,
  meanRetailFee:0,meanRetailShipping:0,meanMaintenance:0,purchasedUnits:10,retailSoldUnits:10,wholesaleSoldUnits:1,
  channels:{wholesale:{grossRecoveryCostRatio:1,netRecoveryCostRatio:1}},
  months:Array.from({length:13},()=>({atRisk:100,retailProbability:probability,wholesaleProbability:0,unknownProbability:0}))};
 return {groups:[group],stock:[{id:'target',name:'target',category:'chair',brand:'X',groupKey:'chair',quantity:1,
  purchaseCost:10000,currentPrice:30000,ageMonths:4,saleAgeMonths:4}],throughput:{purchaseUnitsPerMonth:1,soldUnitsPerMonth:10}};
}
const settings={months:1,targetInventory:1000000,initialCash:0,warehouseSpaces:1,monthlyPurchaseLimit:1,
 monthlyMaintenanceLimit:1,monthlySalesLimit:10,monthlyOtherSga:0,monthlyFixedRent:0,procurementDays:0,preparationDays:0,
 retailSettlementDays:0,wholesaleSettlementDays:0,monthlyLossRate:0};

test('9000 and 18000 sale expectations retain the same capital and terminal valuation basis',()=>{
 const data=fixture();
 const a=evaluateTurnoverPolicy(data,{...settings,newSaleMultiplier:2});
 const b=evaluateTurnoverPolicy(data,{...settings,newSaleMultiplier:2},{chair:1});
 close(a.metrics.retailRevenue,9000);close(b.metrics.retailRevenue,18000);
 close(a.metrics.economicProfit,6000);close(b.metrics.economicProfit,12000);
 for(const result of [a,b]){
  close(result.metrics.economicProfit,result.metrics.operatingProfit+result.metrics.terminalReserveChange);
  close(result.metrics.economicProfit,result.metrics.endingRecoverableWealth-settings.initialCash-result.metrics.openingKnownTerminalNet);
 }
});

test('spare cash and area cannot be credited as incremental replacement earnings',()=>{
 const data=fixture(0);data.groups[0].months[0].retailProbability=1;
 const [item]=compareTurnoverDecisions(data,{...settings,initialCash:100000,warehouseSpaces:100,monthlyFixedRent:1000});
 for(const comparison of item.comparisons){
  close(comparison.incrementalPurchasedQty,0);close(comparison.holdExpected,0);close(comparison.replacementExpected,0);close(comparison.delta,0);
 }
 assert.equal(item.candidate,false);
});

test('one and three month comparisons use identical horizons regardless of the portfolio display horizon',()=>{
 const data=fixture(.2);
 const one=compareTurnoverDecisions(data,{...settings,months:1})[0];
 const annual=compareTurnoverDecisions(data,{...settings,months:12})[0];
 assert.deepEqual(one.comparisons,annual.comparisons);
 assert.deepEqual(one.comparisons.map(x=>x.months),[1,3]);
 close(one.holdExpected,one.comparisons[0].holdExpected);
 assert.ok(one.comparisons[1].holdExpected>one.comparisons[0].holdExpected);
});

test('opening force-sale state stays isolated from newly purchased cohorts and subsequent replays',()=>{
 const data=fixture(0),before=JSON.stringify(data);
 const first=compareTurnoverDecisions(data,settings)[0];
 for(const comparison of first.comparisons){
  // The target is sold once, then its replacement remains unsold. A forced flag
  // copied into fresh cohorts would repeatedly liquidate and repurchase it.
  close(comparison.holdPurchasedQty,0);
  close(comparison.replacementPurchasedQty,1);
  close(comparison.incrementalPurchasedQty,1);
  close(comparison.holdExpected,0);close(comparison.replacementExpected,0);
 }
 assert.equal(JSON.stringify(data),before);
 assert.deepEqual(compareTurnoverDecisions(data,settings)[0],first);
 const baseline=evaluateTurnoverPolicy(data,settings);
 close(baseline.metrics.wholesaleQty,0);close(baseline.metrics.endingInventory,10000);
});

test('a seven day wholesale settlement permits a later same-month purchase and reduces available selling time',()=>{
 const data=fixture(.1);data.groups[0].months[0].retailProbability=.7;
 const instant=compareTurnoverDecisions(data,settings)[0].comparisons[0];
 const delayed=compareTurnoverDecisions(data,{...settings,wholesaleSettlementDays:7})[0].comparisons[0];
 const blocked=compareTurnoverDecisions(data,{...settings,wholesaleSettlementDays:45})[0].comparisons[0];
 assert.ok(delayed.replacementPurchasedQty>0);assert.ok(delayed.replacementExpected<instant.replacementExpected);
 close(blocked.replacementPurchasedQty,0);assert.ok(blocked.replacementReceivables>0);
});

test('intake wait cannot sell before listing and unsupported existing listing dates never borrow purchase age',()=>{
 const data=fixture(.5);
 const delayed=evaluateTurnoverPolicy({...data,stock:[]},{...settings,initialCash:10000,procurementDays:30,preparationDays:15});
 close(delayed.metrics.retailQty,0);close(delayed.metrics.endingInventory,10000);
 const unlisted={...data,stock:data.stock.map(row=>({...row,saleAgeMonths:null,ageMonths:40}))};
 const result=evaluateTurnoverPolicy(unlisted,{...settings,monthlyPurchaseLimit:0},{chair:1});
 close(result.metrics.retailQty,0);close(result.metrics.wholesaleQty,0);close(result.metrics.endingInventory,10000);
 const [item]=compareTurnoverDecisions(unlisted,settings);
 assert.equal(item.candidate,false);assert.equal(item.comparisons[0].funding,'unverified');
});

test('observed matched wholesale ratios scale to the target cost and fees may require a cash payment',()=>{
 const receipt=estimateWholesaleReceipt({grossRecoveryCostRatio:.8,netRecoveryCostRatio:.7},20000,{});
 close(receipt.gross,16000);close(receipt.net,14000);assert.equal(receipt.supported,true);
 const paid=estimateWholesaleReceipt(null,100,{wholesaleCostRatio:1,wholesaleTransport:150});close(paid.net,-50);
 const data=fixture(0);data.groups[0].channels.wholesale={grossRecoveryCostRatio:.8,netRecoveryCostRatio:.7};
 const result=evaluateTurnoverPolicy(data,{...settings,monthlyPurchaseLimit:0});
 close(result.metrics.endingTerminalNet,7000);close(result.metrics.economicProfit,0);
 close(result.metrics.operatingProfit,0);close(result.metrics.terminalReserveChange,0);
});

test('dated zero-proceeds competing exits remove inventory and book value without becoming retail sales',()=>{
 const data=fixture(0);for(const m of data.groups[0].months)m.disposalProbability=.25;
 const result=evaluateTurnoverPolicy(data,{...settings,monthlyPurchaseLimit:0});
 close(result.metrics.lostQty,.25);close(result.metrics.inventoryLoss,2500);
 close(result.metrics.endingInventory,7500);close(result.metrics.endingTerminalNet,7500);
 close(result.metrics.revenue,0);close(result.metrics.economicProfit,-2500);
});

test('month-end forced wholesale cannot sell the quantity already lost during the month',()=>{
 const data=fixture(0);for(const m of data.groups[0].months)m.disposalProbability=.25;
 const result=evaluateTurnoverPolicy(data,{...settings,monthlyPurchaseLimit:0},{chair:5});
 close(result.metrics.lostQty,.25);close(result.metrics.inventoryLoss,2500);
 close(result.metrics.wholesaleQty,.75);close(result.metrics.wholesaleRevenue,7500);
 close(result.metrics.endingInventory,0);
});

test('a month-end wholesale deadline cannot suppress configured shrinkage either',()=>{
 const data=fixture(0);
 const result=evaluateTurnoverPolicy(data,{...settings,monthlyPurchaseLimit:0,monthlyLossRate:.25},{chair:5});
 close(result.metrics.lostQty,.25);close(result.metrics.wholesaleQty,.75);
 close(result.metrics.wholesaleRevenue,7500);close(result.metrics.inventoryLoss,2500);
});

test('opening inventory uses the most specific supported profile without duplicating sourcing weights',()=>{
 const data=fixture(.1);
 data.productProfiles=[{...data.groups[0],key:'specific',match:{category:'chair',brand:'X'},specificity:1,
  months:data.groups[0].months.map(m=>({...m,retailProbability:.9}))}];
 const [candidate]=compareTurnoverDecisions(data,{...settings,monthlyPurchaseLimit:0});close(candidate.probability,.9);
 const result=evaluateTurnoverPolicy(data,{...settings,initialCash:100000,warehouseSpaces:100});
 close(result.metrics.boughtQty,1);close(result.metrics.retailRevenue,30000);
});

test('inferred funding is conditional and cash payments cannot hide behind later sales in a tick',()=>{
 const data=fixture(1);
 const [candidate]=compareTurnoverDecisions(data,{...settings,initialCash:null,targetInventory:100000});
 assert.equal(candidate.candidate,false);assert.equal(candidate.comparisons[0].funding,'unverified');
 data.groups[0].channels.wholesale={grossRecoveryCostRatio:0,netRecoveryCostRatio:-.5};
 const result=evaluateTurnoverPolicy(data,{...settings,monthlyPurchaseLimit:0},{chair:1});
 assert.equal(result.metrics.funding,'shortfall');close(result.metrics.cashShortfall,5000);
});


test('fractional listing age integrates both monthly hazard bins exactly',()=>{
 const data=fixture(0);data.stock[0].saleAgeMonths=.5;
 data.groups[0].months[0].retailProbability=.2;data.groups[0].months[1].retailProbability=.6;
 const result=evaluateTurnoverPolicy(data,{...settings,monthlyPurchaseLimit:0});
 const expected=1-Math.sqrt((1-.2)*(1-.6));close(result.metrics.retailQty,expected);
});

test('partial terminal stock stays unknown while annual economic value reconciles to accounting profit and reserves',()=>{
 const data=fixture(.3);data.groups[0].channels.wholesale={grossRecoveryCostRatio:.8,netRecoveryCostRatio:.7};
 for(const months of [1,3,12]){
  const result=evaluateTurnoverPolicy(data,{...settings,months,initialCash:100000,warehouseSpaces:10});
  close(result.metrics.economicProfit,result.metrics.operatingProfit+result.metrics.terminalReserveChange);
  assert.ok(result.metrics.boughtQty<=months+1e-6);close(result.metrics.storage,0);
 }
 data.unresolvedStock=[{id:'unknown',quantity:1,purchaseCost:null,ageMonths:null}];
 const result=evaluateTurnoverPolicy(data,settings);assert.equal(result.metrics.economicProfit,null);
 assert.equal(result.metrics.endingTerminalNet,null);assert.equal(result.metrics.funding,'unverified');
});
