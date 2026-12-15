import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateStoppingDecision,nextMonthRisk,analyzeStoppingDecisions} from './turnover-stopping.js';
import {analyzeHistory} from './turnover-stats.js';
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
const item={id:'a',name:'chair',category:'chair',purchaseCost:5000,currentPrice:20000,ageMonths:8,saleAgeMonths:0,quantity:1};
const costs={wholesaleNet:10000,retailFee:0,retailShipping:0,monthlyStorage:1000,monthlyMaintenance:0};
function group(probabilities=.2){return {key:'chair',category:'chair',recordCount:100,monthlyStorage:1000,meanRetailPrice:20000,
  months:Array.from({length:12},(_,i)=>{const p=Array.isArray(probabilities)?probabilities[i]:probabilities;
    return {retailProbability:p,wholesaleProbability:0,unknownProbability:0,disposalProbability:0,giveawayProbability:0,
      conditionalRetention:1-p,atRiskRecords:100,atRisk:100};})};}
test('same horizon liquidation includes survivors; sunk cost does not change forward decision',()=>{
  const a=evaluateStoppingDecision(item,group(),{},costs),b=evaluateStoppingDecision({...item,purchaseCost:90000,ageMonths:80},group(),{},costs);
  close(a.path[0].terminalRecovery,8000);close(a.path[0].retailCash,4000);close(a.path[0].futureBurden,900);
  close(a.path[0].waitNet,11100);close(a.path[0].delta,1100);
  assert.deepEqual(a.path,b.path);assert.equal(a.lifetimeProfitNow,null);
});
test('all future horizons are compared, including a later hazard spike after a negative first month',()=>{
  const r=evaluateStoppingDecision(item,group([0,.9,...Array(10).fill(0)]),{},costs);
  assert.ok(r.path[0].delta<0);assert.ok(r.path[1].delta>0);assert.equal(r.action,'wait');
  assert.equal(r.suggestedAdditionalMonths,2);assert.equal(r.recommendedMonths,2);
});
test('12-month boundary maximum is not a deadline',()=>{
  const r=evaluateStoppingDecision(item,group(.2),{},{...costs,monthlyStorage:0});
  assert.equal(r.bestComparedAdditionalMonths,12);assert.equal(r.recommendedMonths,null);assert.equal(r.boundaryLimited,true);assert.equal(r.reassessInMonths,1);
});
test('zero retail demand with complete observed horizon supports immediate wholesale',()=>{
  const r=evaluateStoppingDecision(item,group(0),{},costs);
  assert.equal(r.action,'wholesale');assert.equal(r.candidate,true);assert.equal(r.reassessInMonths,0);
});

test('finite aged support allows a provisional interior deadline or wholesale but never a last-bin deadline',()=>{
  const g=group([0,0,0,0,0,0,0,0,0,.9,0,0]);
  const r=evaluateStoppingDecision({...item,saleAgeMonths:9},g,{},costs);
  assert.equal(r.supportedAdditionalMonths,3);assert.equal(r.suggestedAdditionalMonths,1);assert.equal(r.recommendedMonths,10);
  const stop=evaluateStoppingDecision({...item,saleAgeMonths:9},group(0),{},costs);
  assert.equal(stop.action,'wholesale');assert.match(stop.reason,/今後3か月/);
  assert.equal(evaluateStoppingDecision({...item,saleAgeMonths:10},group(0),{},costs).action,'conditional');
});

test('unknown sale recovery scenarios may agree on an interior deadline without requiring unknown events to vanish',()=>{
  const g=group([0,.9,...Array(10).fill(0)]);g.months.forEach(m=>{m.unknownProbability=.001;m.conditionalRetention-=.001;});
  const r=evaluateStoppingDecision(item,g,{},costs);
  assert.equal(r.bestComparedAdditionalMonths,2);assert.equal(r.alternativeBestAdditionalMonths,2);assert.equal(r.suggestedAdditionalMonths,2);
});

test('different best horizons under unknown-channel recovery assumptions do not become a deadline',()=>{
  const g=group([.9,...Array(11).fill(0)]);g.months[2].unknownProbability=.9;g.months[2].conditionalRetention=.1;
  const r=evaluateStoppingDecision(item,g,{},costs);
  assert.equal(r.bestComparedAdditionalMonths,1);assert.equal(r.alternativeBestAdditionalMonths,3);
  assert.equal(r.recommendedMonths,null);assert.equal(r.suggestedAdditionalMonths,null);
});
test('current listing age selects survivors and a missing clock never borrows purchase age',()=>{
  const g=group([.9,.1,...Array(10).fill(0)]);
  close(evaluateStoppingDecision({...item,saleAgeMonths:1},g,{},costs).probability,.1);
  assert.equal(evaluateStoppingDecision({...item,saleAgeMonths:null},g,{},costs).probability,null);
  assert.equal(evaluateStoppingDecision({...item,saleAgeMonths:12},g,{},costs).path.length,0);
  close(nextMonthRisk(group(.36),.5).retail,.36);
});
test('missing future costs remain unknown while probability and expense ceiling are useful',()=>{
  const r=evaluateStoppingDecision(item,group(),{},{...costs,monthlyMaintenance:null});
  assert.equal(r.action,'insufficient');assert.equal(r.path[0].waitNet,null);assert.ok(r.probability>0);
  close(r.breakEvenMonthlyBurden,2000/.9);assert.ok(r.costs.missing.includes('今後の月額追加整備費'));
  const shipping=evaluateStoppingDecision(item,group(),{},{...costs,retailShipping:null});
  assert.equal(shipping.breakEvenMonthlyBurden,null);assert.equal(shipping.path[0].delta,null);
  close(shipping.path[0].unknownExpenseBudget,1100);
});
test('one bulk lot cannot satisfy independent evidence and unknown sales block confident liquidation',()=>{
  const g=group(0);g.months.forEach(m=>{m.atRiskRecords=1;m.atRisk=1000;});
  assert.equal(evaluateStoppingDecision(item,g,{},costs).action,'insufficient');
  const unknown=group(0);unknown.months.forEach(m=>{m.unknownProbability=.2;m.conditionalRetention=.8;});
  const r=evaluateStoppingDecision(item,unknown,{},costs);
  assert.equal(r.action,'conditional');assert.ok(r.path[0].deltaUpper>r.path[0].delta);
});
test('standalone decisions ignore global sales capacity, inferred cash, and replacement assumptions',()=>{
  const history={groups:[group()],bands:[],productProfiles:[],stock:[{...item,groupKey:'chair'}],unresolvedStock:[]};
  const a=analyzeStoppingDecisions(history,{monthlySalesLimit:1,initialCash:0,newSaleMultiplier:0},{a:costs});
  const b=analyzeStoppingDecisions(history,{monthlySalesLimit:1000,initialCash:1e9,newSaleMultiplier:50},{a:costs});
  assert.deepEqual(a,b);
});

test('sparse specific profile falls back to an age-supported category and exposes a real reassessment date',()=>{
  const broad=group(.2),narrow={...group(),key:'specific',specificity:1,match:{category:'chair',brand:'X'},
    months:group().months.map(m=>({...m,atRiskRecords:1}))};
  const history={asOf:'2026-12-15',groups:[broad],bands:[],productProfiles:[narrow],stock:[{...item,brand:'X',groupKey:'chair'}],unresolvedStock:[]};
  const r=analyzeStoppingDecisions(history,{}, {'*':{monthlyMaintenance:0,retailShipping:0,retailFeeRate:0},a:costs}).products[0];
  assert.equal(r.groupKey,'chair');assert.equal(r.reassessOn,'2027-01-15');
});
test('monthly independent support excludes observations already removed at the previous boundary',()=>{
  const records=Array.from({length:20},(_,i)=>({id:String(i),name:'チェア'+i,category:'ダイニングチェア',quantity:50,
    purchaseCost:1000,purchaseDate:'2025-01-01',saleStartDate:'2025-01-01',saleEndDate:'2025-02-01',status:'sold',channel:'retail',salePrice:3000}));
  const h=analyzeHistory(records,{}, {asOf:'2026-01-01'});
  assert.equal(h.groups[0].months[0].atRiskRecords,20);assert.equal(h.groups[0].months[1].atRiskRecords,0);
});

test('split IDs from the same dated purchase lot do not create twenty independent samples',()=>{
  const records=Array.from({length:20},(_,i)=>({id:String(i),name:'【'+i+'】チェア',category:'ダイニングチェア',quantity:1,
    purchaseCost:1000,purchaseDate:'2025-01-01',saleStartDate:'2025-01-01',status:'stock'}));
  const h=analyzeHistory(records,{}, {asOf:'2025-04-01'});
  assert.equal(h.groups[0].months[0].atRisk,20);assert.equal(h.groups[0].months[0].atRiskRecords,1);
  assert.equal(analyzeStoppingDecisions(h,{}, {'*':{...costs,retailPrice:20000}}).products[0].action,'insufficient');
  const unknown=analyzeHistory(records.map(r=>({...r,purchaseDate:null})),{},{asOf:'2025-04-01'});
  assert.equal(unknown.groups[0].months[0].atRiskRecords,0);
});
