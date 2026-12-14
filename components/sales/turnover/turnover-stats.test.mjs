import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeHistory,categoryStorage,classifyCategory,estimateSurvival,monthsBetween,validateHistory}
  from './turnover-stats.js';

const close=(v,n)=>assert.ok(Math.abs(v-n)<1e-8,`${v} != ${n}`);
const row=(data={})=>({id:'x',name:'ダイニングチェア',category:'ダイニングチェア',brand:'test',
  purchaseDate:'2024-01-01',purchaseCost:10000,quantity:1,currentPrice:25000,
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
  const a=history([retail({fee:null,purchaseDate:null}),row({id:'q',quantity:null}),row({id:'status',status:'unknown'}),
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
  const records=[retail({id:'old',purchaseDate:'2023-10-01',saleDate:'2024-04-01'}),
    row({id:'long',purchaseDate:'2023-08-01'}),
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
