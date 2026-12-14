import test from 'node:test';
import assert from 'node:assert/strict';
import {runTurnoverSimulation} from '../../../components/sales/turnover/turnover-engine.js';

const category='ダイニングチェア';
const baseSettings={months:12,targetInventory:1000,warehouseSpaces:2,initialCash:100,monthlyPurchaseLimit:1,
  monthlyMaintenanceLimit:1,monthlySalesLimit:2,monthlyOtherSga:5,monthlyFixedRent:10,wholesaleCostRatio:1};
function dataset(prob=.5, age=0, quantity=1) {
  const months=Array.from({length:12},()=>({atRisk:15,retailProbability:prob,wholesaleProbability:0,unknownProbability:0}));
  const group={key:category,category,months,purchasedUnits:20,soldUnits:10,retailSoldUnits:10,
    meanCost:100,meanRetailPrice:250,meanRetailFee:10,meanRetailShipping:0,meanMaintenance:0,monthlyStorage:10,space:1};
  return {groups:[group],bands:[],stock:[{id:'1',name:'A',category,quantity,purchaseCost:100,currentPrice:280,
    ageMonths:age,groupKey:category,monthlyStorage:10,space:1}],throughput:{purchaseUnitsPerMonth:1,soldUnitsPerMonth:2}};
}
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-6,`expected ${expected}, got ${actual}`);

test('annual comparison includes the conventional policy, 12 timing choices, space-limited plan and sensitivity',()=>{
  const r=runTurnoverSimulation(dataset(),baseSettings);
  assert.equal(r.status,'ok');
  assert.deepEqual(r.scenarios.map(s=>s.threshold),Array.from({length:12},(_,i)=>i+1));
  assert.equal(r.baseline.monthly.length,12);
  assert.equal(r.sensitivity.length,8);
  assert.deepEqual(r.sensitivity.slice(0,5).map(c=>c.wholesaleCostRatio),[.8,.9,1,1.1,1.2]);
  assert.ok(r.optimized.metrics.economicContribution>=r.baseline.metrics.economicContribution-1e-6);
  assert.ok(r.optimized.metrics.economicContribution>=r.bestUniform.metrics.economicContribution-1e-6);
  for(const s of [r.baseline,...r.scenarios,r.optimized]) {
    let cash=baseSettings.initialCash;
    for(const m of s.monthly) {
      close(m.cash,cash+m.cashRecovered-m.purchases-m.maintenance-m.storage-m.otherSga);
      close(m.revenue,m.retailRevenue+m.wholesaleRevenue);
      assert.ok(m.boughtQty<=1+1e-8 && m.retailQty+m.wholesaleQty<=2+1e-8);
      assert.ok(m.occupiedSpaces<=2+1e-8);
      cash=m.cash;
    }
    close(s.metrics.operatingProfit,s.metrics.revenue-s.metrics.cogs-s.metrics.sellingCosts-s.metrics.maintenance-s.metrics.storage-s.metrics.otherSga);
  }
});

test('first-month expected sale, book COGS, fixed rent and contribution match hand calculation',()=>{
  const r=runTurnoverSimulation(dataset(),{...baseSettings,months:1,monthlyPurchaseLimit:0});
  const m=r.baseline.metrics;
  close(m.retailRevenue,125);close(m.cogs,50);close(m.sellingCosts,5);close(m.storage,10);close(m.allocatedStorage,7.5);
  close(m.operatingProfit,55);close(m.averageInventory,75);close(m.turnoverMonths,1.5);
  const forced=r.scenarios[0].metrics;
  close(forced.wholesaleRevenue,50);close(forced.cogs,100);close(forced.wholesaleProfit,0);
  close(forced.storage,m.storage);close(forced.averageInventory,75);
  const variable=runTurnoverSimulation(dataset(),{...baseSettings,months:1,monthlyPurchaseLimit:0,storageMode:'variable'}).baseline.metrics;
  close(variable.storage,7.5);close(variable.operatingProfit,57.5);
});
test('known marked-down prices cap only the corresponding current units, including their individual hold value',()=>{
  const d=dataset(1,0,2);
  d.stock[0].currentPrice=150;
  d.stock.push({...d.stock[0],id:'regular',quantity:1,currentPrice:null});
  let r=runTurnoverSimulation(d,{...baseSettings,months:1,initialCash:1000,warehouseSpaces:10,monthlySalesLimit:10});
  // Two current units at 150, one current + one newly sourced unit at 250.
  close(r.baseline.metrics.retailRevenue,800);close(r.baseline.metrics.retailQty,4);
  const marked=r.candidates.find(c=>c.id==='1'),regular=r.candidates.find(c=>c.id==='regular');
  close(marked.expectedSalePrice,150);close(regular.expectedSalePrice,250);
  // Fixed rent belongs to the shared portfolio and cancels in a single-item decision.
  close(marked.holdExpected,40);close(regular.holdExpected,140);
  r=runTurnoverSimulation({...d,stock:d.stock.map(b=>({...b,ageMonths:12}))},{...baseSettings,months:1,monthlySalesLimit:5,monthlyPurchaseLimit:0});
  close(r.scenarios[0].metrics.wholesaleRevenue,300);
});

test('aged opening lots recycle capital once, and a sale capacity of one caps both channels',()=>{
  const r=runTurnoverSimulation(dataset(1,14),{...baseSettings,months:1,warehouseSpaces:1,initialCash:0,
    monthlySalesLimit:1,wholesaleFeeRate:.1,wholesaleTransport:5});
  const m=r.scenarios[0].monthly[0];
  close(m.wholesaleRevenue,100);close(m.wholesaleCash,85);close(m.wholesaleProfit,-15);
  close(m.boughtQty,.85);close(m.retailQty,0);close(m.inventory,85);close(m.cash,-15);
  const ratio=runTurnoverSimulation(dataset(0,12),{...baseSettings,months:1,monthlyPurchaseLimit:0,wholesaleCostRatio:.8});
  close(ratio.scenarios[0].metrics.wholesaleRevenue,125);
});

test('missing costs remain missing in reported operating profit and unknown durations tie up capacity',()=>{
  const d=dataset();d.stock[0].ageMonths=null; d.groups[0].meanRetailFee=null;
  const r=runTurnoverSimulation(d,{...baseSettings,months:1,warehouseSpaces:1,monthlyOtherSga:null});
  assert.equal(r.status,'provisional');assert.equal(r.excluded,1);
  assert.equal(r.optimizationBasis,'economicContribution');assert.equal(r.baseline.metrics.operatingProfit,null);assert.equal(r.baseline.metrics.otherSga,null);
  close(r.baseline.metrics.purchases,0);close(r.baseline.metrics.averageInventory,100);
  assert.equal(r.candidates[0].probability,null);
  assert.equal(runTurnoverSimulation({groups:[],stock:[]},{}).status,'unavailable');
});

test('historic wholesale is distinct, probabilities depend on attained age and worse demand affects only new entrants',()=>{
  const d=dataset(0,13);d.groups[0].tail={retailProbability:.2,wholesaleProbability:.3,unknownProbability:0};d.groups[0].meanWholesalePrice=80;
  d.groups[0].channels={wholesale:{grossRecoveryCostRatio:.8}};
  const r=runTurnoverSimulation(d,{...baseSettings,months:1,monthlyPurchaseLimit:0});
  close(r.baseline.metrics.wholesaleRevenue,24);close(r.baseline.metrics.retailRevenue,50);
  close(r.candidates[0].probability,.2);close(r.candidates[0].cumulativeStorage,130);
  const later=dataset(0,23);later.groups[0].tail=d.groups[0].tail;later.groups[0].channels=d.groups[0].channels;
  const comparison=runTurnoverSimulation(later,{...baseSettings,months:1,monthlyPurchaseLimit:0});
  close(comparison.candidates[0].holdExpected,r.candidates[0].holdExpected);
  const bad=r.sensitivity.find(row=>row.label.includes('2割'));
  close(bad.metrics.retailRevenue,r.optimized.metrics.retailRevenue);
});
test('missing cash expenses do not appear as zero or as a fully known receipt in a modeled sale',()=>{
  const d=dataset();d.groups[0].meanRetailShipping=null;d.groups[0].meanMaintenance=null;
  const s=runTurnoverSimulation(d,{...baseSettings,months:3,monthlyOtherSga:null});
  assert.ok(s.missingCosts.includes('通常配送費'));assert.ok(s.missingCosts.includes('メンテナンス費'));
  for(const m of [s.baseline.metrics,...s.baseline.monthly]) {
    assert.equal(m.cashRecovered,null);assert.equal(m.sellingCosts,null);assert.equal(m.otherSga,null);
    if(m.boughtQty>0) assert.equal(m.maintenance,null);
    assert.ok(Number.isFinite(m.knownCashRecovered));assert.equal(m.operatingProfit,null);
  }
  assert.equal(s.baseline.metrics.endingCash,null);assert.equal(s.baseline.metrics.cashShortfall,null);
  assert.equal(s.baseline.monthly[0].cash,null);
});
test('a nonannual horizon aggregates the observed months and discloses financing shortfalls',()=>{
  const r=runTurnoverSimulation(dataset(0),{...baseSettings,months:6,initialCash:0,monthlyPurchaseLimit:0,monthlySalesLimit:0});
  const m=r.baseline.metrics;
  assert.equal(r.baseline.monthly.length,6);close(m.storage,60);close(m.otherSga,30);close(m.operatingProfit,-90);
  close(m.averageInventory,100);assert.equal(m.turnoverMonths,null);
  assert.equal(m.cashShortfall,90);assert.equal(m.endingCash,-90);assert.equal(r.baseline.monthly[5].cash,-90);
  assert.equal(r.optimized.metrics.funding,'shortfall');
});
test('a lower-profit funded holding policy ranks ahead of a more profitable policy that cannot pay bills',()=>{
  const r=runTurnoverSimulation(dataset(.2,3),{...baseSettings,months:1,initialCash:0,monthlyPurchaseLimit:0,
    monthlyFixedRent:60,monthlyOtherSga:10,wholesaleFeeRate:.1});
  assert.equal(r.baseline.metrics.funding,'shortfall');assert.equal(r.bestUniform.metrics.funding,'funded');
  assert.equal(r.optimized.metrics.funding,'funded');assert.equal(r.optimized.thresholds[category],4);
  assert.ok(r.optimized.metrics.operatingProfit<r.baseline.metrics.operatingProfit);
  assert.ok(r.optimized.metrics.cashShortfall===0 && r.baseline.metrics.cashShortfall>0);
});

test('replacement is bounded by available cash, capacity, stock book and real sourcing evidence',()=>{
  for(const change of [{initialCash:0},{monthlyMaintenanceLimit:0},{monthlyPurchaseLimit:0},{targetInventory:100},{warehouseSpaces:1}]) {
    const r=runTurnoverSimulation(dataset(0),{...baseSettings,...change,months:1});
    close(r.baseline.metrics.purchases,0);
  }
  const d=dataset(1);d.groups[0].months.forEach(m=>{m.unknownProbability=.5;m.retailProbability=0;});
  Object.assign(d.groups[0],{retailSoldUnits:2,wholesaleSoldUnits:2,unknownSoldUnits:5});
  const r=runTurnoverSimulation(d,{...baseSettings,months:1,monthlyPurchaseLimit:0});
  close(r.baseline.metrics.retailQty,.25);close(r.baseline.metrics.wholesaleQty,.25);
});

test('individual one-month marginal decision excludes incurred storage and respects reinvestment constraints',()=>{
  const d=dataset(0,15);
  d.groups[0].months[0].retailProbability=1;
  d.groups[0].tail={retailProbability:0,wholesaleProbability:0};
  const cfg={...baseSettings,months:2,initialCash:0,warehouseSpaces:1,monthlySalesLimit:5,monthlyFixedRent:0,monthlyOtherSga:0};
  const r=runTurnoverSimulation(d,cfg),item=r.candidates[0];
  close(item.holdExpected,0);close(item.replacementExpected,140);close(item.delta,140);
  close(item.cumulativeStorage,150);assert.equal(item.candidate,true);
  const blocked=runTurnoverSimulation(d,{...cfg,monthlyMaintenanceLimit:0}).candidates[0];
  assert.equal(blocked.candidate,false);
});

test('small portfolios evaluate every category policy and reserve known capital of unclassified actual stock',()=>{
  const d=dataset();
  d.groups.push({...d.groups[0],category:'ソファ',key:'ソファ',space:5});
  d.unresolvedStock=[{id:'unknown-category',name:'未分類',purchaseCost:50,quantity:2,ageMonths:3}];
  const r=runTurnoverSimulation(d,{...baseSettings,months:2,targetInventory:200});
  assert.equal(r.optimized.searchMethod,'exhaustive');assert.equal(r.optimized.evaluations,169);
  assert.equal(r.excluded,2);assert.equal(r.candidates.find(i=>i.id==='unknown-category').category,'未分類');
  close(r.baseline.monthly[0].boughtQty,0);
  assert.ok(r.baseline.monthly.every(m=>m.inventory>=100));
});
