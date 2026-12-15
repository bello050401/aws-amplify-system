import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeHistory,categoryStorage,classifyCategory,estimateSurvival,monthsBetween,validateHistory}
  from './turnover-stats.js';

const close=(v,n)=>assert.ok(Math.abs(v-n)<1e-8,`${v} != ${n}`);
const row=(data={})=>({id:'x',name:'ダイニングチェア',category:'ダイニングチェア',brand:'test',
  // Explicit registered listing date preserves original fixture intent under the strict sales clock.
  purchaseDate:'2024-01-01',saleStartDate:'2024-01-01',purchaseCost:10000,quantity:1,currentPrice:25000,
  status:'stock',channel:'unknown',saleDate:null,salePrice:null,fee:null,shipping:null,maintenance:0,...data});
const retail=(data={})=>row({status:'sold',saleDate:'2024-02-01',channel:'retail',salePrice:30000,fee:3000,shipping:1000,...data});
const history=(rows,settings={})=>analyzeHistory(rows,settings,{asOf:'2024-04-01'});
test('storage, cautious taxonomy and calendar anniversary conventions',()=>{
  assert.equal(categoryStorage('ダイニングチェア').monthlyStorage,550);
  assert.equal(categoryStorage('照明').monthlyStorage,1375);
  assert.equal(categoryStorage('小物').monthlyStorage,250);
  assert.equal(categoryStorage('小物').space,null);
  assert.equal(categoryStorage('ベンチ',{rentPerTsubo:6000,chairsPerTsubo:10}).monthlyStorage,1200);
  assert.equal(categoryStorage('ソファ',{categories:{ソファ:{space:2}}}).monthlyStorage,1100);
  assert.equal(classifyCategory('チェア/ベンチ/スツール','名作スツール'),'スツール');
  assert.equal(classifyCategory('','ペルシャ絨毯'),'ラグ・カーペット');
  assert.equal(classifyCategory('','ハーマンミラー セイル'),'未分類');
  assert.equal(classifyCategory('','ルイスポールセン PH5 ペンダントライト ブラック'),'照明');
  assert.equal(classifyCategory('','商品A ブラック'),'未分類');
  assert.equal(classifyCategory('','ブラック ウッドラック'),'収納家具');
  assert.equal(classifyCategory('','ハーマンミラーのミラー 鏡'),'ミラー');
  assert.equal(classifyCategory('','Herman Miller table lamp'),'照明');
  assert.equal(classifyCategory('','デスクライト'),'照明');
  assert.equal(classifyCategory('ダイニングチェア','柏木工 テーブルとチェアの3点セット'),'未分類');
  assert.equal(classifyCategory('','ダイニングセット 5点'),'未分類');
  assert.equal(classifyCategory('','スタッキングチェア 4脚セット'),'ダイニングチェア');
  assert.equal(classifyCategory('','テーブルとチェアのセット写真 テーブルのみ'),'テーブル（分解保管）');
  assert.equal(classifyCategory('','商品A 検索用：ソファ チェア'),'未分類');
  assert.equal(classifyCategory('','ブランドA'),'未分類');
  assert.equal(monthsBetween('2024-01-31','2024-02-29'),1);
  assert.equal(monthsBetween('2024-02-29','2024-02-28'),null);
  assert.equal(monthsBetween('2024-02-30','2024-03-01'),null);
});
test('censoring uses exact times, with retail, wholesale and unidentified sale as competing exits',()=>{
  const curve=estimateSurvival([
    {ageMonths:0.3,quantity:2,event:'censored'}, {ageMonths:0.5,quantity:3,event:'retail'},
    {ageMonths:1,quantity:1,event:'wholesale'}, {ageMonths:0.5,quantity:1,event:'unknown'},
    {ageMonths:2,quantity:3,event:'censored'}]);
  const m=curve.months[0];
  assert.equal(m.atRisk,10);assert.equal(m.censored,2);close(m.retailProbability,3/8);
  close(m.wholesaleProbability,1/8);close(m.unknownProbability,1/8);
  close(m.retainedProbability,3/8);assert.equal(curve.medianMonths,0.5);
  assert.equal(curve.months[1].atRisk,3);assert.equal(curve.months[1].retailProbability,0);
  assert.equal(curve.months[2].retailProbability,null);
  assert.equal(curve.restrictedMeanMonths,null);
});
test('a single early-censored record cannot establish a full-month zero; true all-exit survival is supported',()=>{
  assert.equal(estimateSurvival([{ageMonths:0.1,quantity:1,event:'censored'}]).months[0].retailProbability,null);
  const c=estimateSurvival([{ageMonths:0.3,quantity:2,event:'retail'}]);
  close(c.restrictedMeanMonths,0.3);assert.equal(c.months[0].retailProbability,1);
  assert.equal(c.months[11].retainedProbability,0);
  const older=estimateSurvival([{ageMonths:15,quantity:1,event:'wholesale'},{ageMonths:18,quantity:2,event:'censored'}]).tail;
  assert.equal(older.exposureUnitMonths,15);close(older.wholesaleProbability,1-Math.exp(-1/15));
});
test('fees, allocated storage, period exposure and costs stay paired with their own records',()=>{
  const g=history([retail({id:'sold',quantity:2}),row({id:'open',quantity:1})]).groups[0];
  assert.equal(g.soldUnits,2);assert.equal(g.stockUnits,1);assert.equal(g.purchasedUnits,3);
  assert.equal(g.meanGrossProfit,20000);assert.equal(g.meanRetailPrice,30000);
  assert.equal(g.cumulativeStorage,2750);
  // Two sold units earn 15,450 each, while the open unit accrued 1,650.
  assert.equal(g.totalNetProfit,29250);close(g.spaceMonthlyReturn,29250/5);
  close(g.capitalAnnualReturn,29250*12/(10000*5));close(g.costRatio,1/3);
  close(g.medianMonths,1);close(g.meanSoldMonths,1);
  // A free disposal still realizes its inventory cost in the portfolio's cost rate.
  const giveaway=history([retail(),retail({salePrice:0})]).groups[0];
  close(giveaway.costRatio,2/3);close(giveaway.meanItemCostRatio,1/3);
});
test('missing expenses, uncertain status and absent dates are reported without zero-filling prices or duration',()=>{
  const a=history([retail({fee:null,purchaseDate:null,saleStartDate:null}),row({id:'q',quantity:null}),row({id:'status',status:'unknown'}),
    row({id:'unclassified',name:'商品A',category:null}),row({id:'rug',category:'ラグ・カーペット'})]);
  const g=a.groups[0];
  assert.equal(g.meanRetailFee,null);assert.equal(g.totalNetProfit,null);assert.equal(g.medianMonths,null);
  assert.equal(g.missing.purchaseDate,1);assert.equal(a.excluded.missingQuantity,1);assert.equal(a.excluded.unknownStatus,1);
  assert.equal(a.unresolvedStock.length,1);assert.equal(a.excluded.rugs,1);
});
test('bands use acquisition-known values, not realized sales; a single bulk lot cannot meet minimum records',()=>{
  const rows=[retail({id:'a',quantity:100}),retail({id:'b',salePrice:200000}), row({id:'c',currentPrice:300000})];
  assert.equal(history(rows,{minBandSamples:4}).bands.length,0);
  const a=history(rows,{minBandSamples:3});
  assert.equal(a.bands.length,1);assert.equal(a.bands[0].band,'3万円未満');
  assert.equal(a.stock[0].groupKey,'ダイニングチェア|3万円未満');
  assert.equal(a.salePriceBands.length,0);
  assert.equal(a.bandBasis.costProxy,102);
});
test('holdout trains only on information observable at the split, and realized holdout prices never change predictions',()=>{
  const records=[retail({id:'old',purchaseDate:'2023-10-01',saleStartDate:'2023-10-01',saleDate:'2024-04-01'}),
    row({id:'long',purchaseDate:'2023-08-01',saleStartDate:'2023-08-01'}),
    retail({id:'later',purchaseDate:'2024-01-01',saleDate:'2024-06-01',salePrice:500000}),
    row({id:'open',purchaseDate:'2024-01-01'})];
  const opts={asOf:'2024-07-01',holdoutMonths:3};
  const a=validateHistory(records,{},opts);
  const b=validateHistory(records.map(r=>r.id==='later'?{...r,salePrice:42,fee:999,currentPrice:20}:r),{},opts);
  assert.equal(a.cutoff,'2024-04-01');assert.ok(a.testUnits>=2);
  assert.equal(a.actualRetailUnits,1);assert.equal(a.predictedRetailUnits,b.predictedRetailUnits);
  assert.equal(a.monetary.retailRevenue.actual,500000);
  assert.equal(a.monetary.retailRevenue.predicted,b.monetary.retailRevenue.predicted);
  assert.equal(b.monetary.retailRevenue.actual,42);
  assert.equal(a.monetary.grossProfit.actual,490000);
  assert.ok(a.brierScore>=0 && a.brierScore<=1);
});

test('registered sales clock governs monthly exact-day mean/median and survival while acquisition governs storage',()=>{
  const a=history([
    retail({id:'short',saleStartDate:'2024-01-22',saleEndDate:'2024-02-01',quantity:3}),
    retail({id:'long',saleStartDate:'2024-01-01',saleEndDate:'2024-02-10'}),
    retail({id:'missing',saleStartDate:null,saleEndDate:'2024-02-10',quantity:2}),
    retail({id:'bad',saleStartDate:'2024-02-11',saleEndDate:'2024-02-10'}),
    retail({id:'no-end',saleDate:null,saleStartDate:'2024-01-01'}),
    row({id:'unlisted',saleStartDate:null})]);
  const m=a.monthlySaleDurations[0],g=a.groups[0];
  assert.equal(m.month,'2024-02');assert.equal(m.units,7);assert.equal(m.datedUnits,4);
  close(m.meanDays,17.5);assert.equal(m.medianDays,10);assert.equal(m.missingStartUnits,2);assert.equal(m.invalidDateUnits,1);
  assert.equal(m.channels.retail.datedUnits,4);assert.equal(m.categories['ダイニングチェア'].meanDays,m.meanDays);
  assert.equal(a.monthlySaleDurationExclusions.missingEndUnits,1);
  assert.equal(a.stock[0].saleAgeMonths,null);assert.equal(a.stock[0].ageMonths,3);
  assert.equal(g.coverage.survivalUnits,4);assert.equal(g.coverage.saleDuration,4);
  assert.equal(a.portfolio.unlistedUnits,1);assert.equal(a.portfolio.capital,10000);
});

test('paired recovery ratios and age buckets never mix unmatched proceeds, expenses or costs',()=>{
  const a=history([
    retail({id:'paired',channel:'wholesale',saleStartDate:'2023-09-01',saleDate:'2024-02-01',purchaseDate:'2023-08-01',salePrice:10000,purchaseCost:10000,fee:1000,shipping:500}),
    retail({id:'no-fee',channel:'wholesale',salePrice:50000,purchaseCost:10000,fee:null}),
    retail({id:'no-cost',channel:'wholesale',salePrice:900000,purchaseCost:null})]);
  const w=a.channels.wholesale;assert.equal(w.pairedUnits,2);assert.equal(w.netRecoveryUnits,1);
  close(w.grossRecoveryCostRatio,3);close(w.netRecoveryCostRatio,.85);
  assert.equal(a.wholesaleBySaleAge.find(b=>b.fromMonths===4).netRecoveryCostRatio,.85);
  assert.equal(a.prepDelay.meanDays,31/3);assert.equal(a.prepDelay.recordCount,3);
});

test('dated disposal and giveaway compete with sales without becoming sales or current stock',()=>{
  const a=history([retail(),row({id:'loss',status:'closed',exitType:'disposal',saleDate:'2024-02-01',salePrice:0}),
    row({id:'gift',status:'closed',exitType:'giveaway',saleDate:'2024-02-01',salePrice:0}),row({id:'open'})]);
  const g=a.groups[0],m=g.months[0];assert.equal(g.soldUnits,1);assert.equal(g.closedUnits,2);assert.equal(a.coverage.stockUnits,1);
  close(m.retailProbability,.25);close(m.disposalProbability,.25);close(m.giveawayProbability,.25);close(m.conditionalRetention,.25);
  assert.equal(a.monthlySaleDurations[0].units,1);
});

test('subgroups require distinct registered-clock evidence and match only acquisition price support',()=>{
  const rows=[retail({id:'a',brand:'A',conditionRating:'B',quantity:100}),retail({id:'b',brand:'A',conditionRating:'B'}),
    row({id:'c',brand:'A',conditionRating:'B'})];
  assert.equal(history(rows,{minBandSamples:4}).productProfiles.length,0);
  const profiles=history(rows,{minBandSamples:3}).productProfiles;
  assert.ok(profiles.some(p=>p.match.brand==='A' && p.match.conditionRating==='B' && p.match.band==='3万円未満'));
  assert.equal(history(rows.map(r=>({...r,saleStartDate:null})),{minBandSamples:2}).productProfiles.length,0);
});

test('missing listing dates never enter holdout and future listing/closure information cannot alter training probabilities',()=>{
  const records=[retail({id:'old',saleStartDate:'2023-10-01',purchaseDate:'2023-10-01',saleDate:'2024-04-01'}),
    row({id:'long',saleStartDate:'2023-08-01',purchaseDate:'2023-08-01'}),
    retail({id:'later',saleDate:'2024-06-01'}),row({id:'missing',saleStartDate:null,quantity:100}),
    retail({id:'future-start',saleStartDate:'2024-05-01',saleDate:'2024-06-01'})];
  const opts={asOf:'2024-07-01',holdoutMonths:3};
  const a=validateHistory(records,{},opts),b=validateHistory(records.map(r=>r.id==='later'?{...r,channel:'wholesale',salePrice:999999,fee:900000,conditionRating:'D'}:r),{},opts);
  assert.equal(a.eligibleUnits,2);assert.equal(a.predictedRetailUnits,b.predictedRetailUnits);
  assert.equal(a.monetary.retailRevenue.predicted,b.monetary.retailRevenue.predicted);
});

test('mixed net settlement rows cannot contaminate wholesale gross or net recovery estimates',()=>{
 const a=history([retail({channel:'wholesale',salePrice:11000,purchaseCost:10000,fee:1000,shipping:0}),
   retail({id:'mixed',channel:'wholesale',salePrice:900000,purchaseCost:10000,settlementBasis:'混在'}),
   retail({id:'free',channel:'wholesale',salePrice:50000,purchaseCost:0})]);
 const w=a.channels.wholesale;assert.equal(w.revenue,961000);close(w.grossRecoveryCostRatio,1.1);close(w.netRecoveryCostRatio,1);
 close(w.netSampleGrossCostRatio,1.1);assert.equal(w.recoveryGrossRecordCount,1);assert.equal(w.recoveryNetRecordCount,1);
});

test('a future registered disposition is censored without leaking its eventual exit type',()=>{
 const a=history([row({status:'closed',exitType:'disposal',saleDate:'2024-05-01',salePrice:0})]);
 assert.equal(a.coverage.stockUnits,1);assert.equal(a.groups[0].disposalUnits,0);assert.equal(a.groups[0].closedUnits,0);
 assert.equal(a.stock[0].exitType,null);assert.equal(a.stock[0].saleEndDate,null);
});

test('monthly acquisition actuals use purchase dates, registered unit cost and quantity, independently of sale channels',()=>{
 const a=history([retail({id:'old',purchaseDate:'2023-12-10',saleDate:'2024-02-10',quantity:4,purchaseCost:2500}),
   row({id:'new',purchaseDate:'2024-03-01',purchaseCost:0,quantity:2}),
   row({id:'missing',purchaseDate:'2024-03-02',purchaseCost:null,quantity:3}),
   row({id:'sofa',category:'ソファ',name:'ソファ',purchaseDate:'2024-03-02',purchaseCost:500,quantity:2})]);
 assert.deepEqual(a.monthlyPurchases.map(m=>m.month),['2023-12','2024-03']);
 assert.deepEqual(a.monthlySaleDurations.map(m=>m.month),['2024-02']);
 assert.equal(a.monthlyPurchases[0].totalCost,10000);
 const march=a.monthlyPurchases[1];assert.equal(march.totalCost,null);assert.equal(march.knownCost,1000);
 assert.equal(march.units,7);assert.equal(march.costKnownUnits,4);assert.equal(march.missingCostUnits,3);
 assert.equal(march.categories['ソファ'].totalCost,1000);assert.equal(march.categories['ダイニングチェア'].knownCost,0);
 const changed=history([retail({purchaseDate:'2023-12-10',saleDate:'2024-02-10',quantity:4,purchaseCost:2500,channel:'wholesale'})]);
 assert.deepEqual(changed.monthlyPurchases[0],a.monthlyPurchases[0]);
});

test('monthly purchase exclusions separate absent, invalid, future and returned records, without inventing missing amounts or quantities',()=>{
 const a=history([row({id:'none',purchaseDate:null}),row({id:'bad',purchaseDate:'2024-02-30'}),
   row({id:'future',purchaseDate:'2024-05-01'}),row({id:'return',returned:true,purchaseReturned:true,quantity:2}),
   row({id:'negative',purchaseCost:-10}),row({id:'q',quantity:null}),
   row({id:'normalized-invalid',purchaseDate:null,purchaseDateIssue:'after-sale'}),
   row({id:'normalized-future',purchaseDate:null,purchaseDateIssue:'future'}),row({id:'unknown',status:'unknown'})]);
 assert.equal(a.monthlyPurchaseExclusions.missingDate.recordCount,1);
 assert.equal(a.monthlyPurchaseExclusions.invalidDate.recordCount,2);
 assert.equal(a.monthlyPurchaseExclusions.futureDate.recordCount,2);
 assert.equal(a.monthlyPurchaseExclusions.returned.units,2);
 assert.equal(a.monthlyPurchaseExclusions.unknownStatus.recordCount,0);
 assert.equal(a.monthlyPurchases[0].knownCost,10000);assert.equal(a.monthlyPurchases[0].totalCost,null);
 assert.equal(a.monthlyPurchases[0].missingCostUnits,1);assert.equal(a.monthlyPurchases[0].missingQuantityRecords,1);
 assert.equal(a.groups[0].recordCount,5); // returned and future rows never enter historical model
});

test('actual monthly and category durations include unclassified sales and retain unknown quantity coverage',()=>{
 const a=history([retail({name:'商品A',category:null,saleStartDate:'2024-01-31',saleEndDate:'2024-02-01',quantity:2}),
   retail({id:'q',saleStartDate:'2024-01-22',saleEndDate:'2024-02-01',quantity:null})]);
 assert.equal(a.monthlySaleDurations[0].units,2);assert.equal(a.monthlySaleDurations[0].meanDays,1);
 assert.equal(a.monthlySaleDurations[0].missingQuantityRecords,1);
 assert.equal(a.monthlyPurchases[0].categories['未分類'].totalCost,20000);
 assert.equal(a.categorySaleDurations['未分類'].medianDays,1);
 assert.equal(a.categorySaleDurations['ダイニングチェア'].meanDays,null);
});

test('monthly sale duration uses exact elapsed days with quantity weights and averages the two middle units for even medians',()=>{
 const a=history([retail({saleStartDate:'2024-01-31',saleEndDate:'2024-02-01',quantity:2}),
   retail({id:'b',saleStartDate:'2024-01-22',saleEndDate:'2024-02-01',quantity:2}),
   retail({id:'wholesale',channel:'wholesale',saleStartDate:'2024-01-02',saleEndDate:'2024-02-01',quantity:1})]);
 const m=a.monthlySaleDurations[0];assert.equal(m.channels.retail.meanDays,5.5);assert.equal(m.channels.retail.medianDays,5.5);
 assert.equal(m.meanDays,10.4);assert.equal(m.medianDays,10);assert.equal(m.recordCount,3);assert.equal(m.datedUnits,5);
});
