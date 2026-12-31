import test from 'node:test';
import assert from 'node:assert/strict';
import {quarterAverages,periodLabel,trendInventoryLabel,axisLabel} from './salesTrendPeriods';
import type {SalesTrendPoint} from './salesViewTypes';
function point(month:number,sales:number,inventory?:number,year=2025):SalesTrendPoint{
  return {year,month,status:'ok',totalSales:sales,totalGrossProfit:sales-50,
    inventory:inventory===undefined?{status:'missing'}:{status:'ok',total:inventory}};
}
test('quarters restart in January and April, including true zero and losses',()=>{
  const result=quarterAverages([point(12,20,8,2024),point(1,0,10),point(2,30),point(3,60,40),point(4,100),point(5,200)]);
  assert.deepEqual(result.map(r=>[r.year,r.month,r.totalSales,r.totalGrossProfit,r.inventory?.total]),[
    [2024,12,20,-30,8],[2025,1,30,-20,25],[2025,4,150,100,undefined]]);
  assert.equal(periodLabel(result[1]),'2025年1〜3月 月平均（3か月分）');
  assert.match(trendInventoryLabel(result[1]),/¥25（2か月分）/);
  assert.equal(periodLabel(result[2]),'2025年4〜5月 月平均（2か月分）');
});
test('no zero padding before sales start; missing and errors remain distinct',()=>{
  const first=quarterAverages([point(1,0),point(2,1),point(3,2)],'2025-02')[0];
  assert.equal(first.totalSales,2);
  assert.equal(first.average?.salesCount,2);
  const [missing,error]=quarterAverages([{...point(1,0),status:'missing'},{...point(4,0,8),status:'error'}]);
  assert.equal(missing.status,'missing');
  assert.equal(error.status,'error');
  assert.equal(error.inventory?.total,8);
});
test('missing inventory does not change sales and a failed inventory read remains visible',()=>{
  const [p]=quarterAverages([{...point(7,100),inventory:{status:'error'}},point(8,200,8),point(9,300,14)]);
  assert.equal(p.totalSales,200);
  assert.equal(p.inventory?.status,'error');
  assert.match(trendInventoryLabel(p),/取得エラー/);
});
test('axis adapts density to narrow screens without losing data',()=>{
  const points=Array.from({length:60},(_,i)=>point(i%12+1,100,50,2020+Math.floor(i/12)));
  const labels=points.map((p,i)=>axisLabel(p,i,points.length,240)).filter(Boolean);
  assert.ok(labels.length>=4&&labels.length<=7);
  assert.equal(quarterAverages(points).length,20);
});

test('future months in the current quarter do not reduce the average',()=>{
  const [p]=quarterAverages([point(4,900),point(5,0),point(6,0)],undefined,{year:2025,month:4,day:11});
  assert.equal(p.totalSales,900);
  assert.match(periodLabel(p),/4月 月平均（1か月分）・当月途中/);
});

test('monthly readout keeps amounts and estimate flags without restoration notes',()=>{
 const p=point(12,100,10149458);
 Object.assign(p.inventory!,{selling:7154268,source:'復元',asOf:'2026-12-31'});
 assert.equal(trendInventoryLabel(p),'在庫金額 ¥10,149,458 / 販売中 ¥7,154,268');
 Object.assign(p.inventory!,{estimated:true,sellingEstimated:true});
 assert.equal(trendInventoryLabel(p),'在庫金額 ¥10,149,458（推計） / 販売中 ¥7,154,268（推計）');
});
