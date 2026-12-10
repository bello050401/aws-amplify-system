import assert from 'node:assert/strict';
import test from 'node:test';
import {buildAnalysis} from './aggregate';
import {cumulativeSales} from './cumulativeSales';
import {queryAnalysis} from './query';
import {normalizedCapturedSalesRecords} from './salesProjection';
import {buildMonthlyAggregates} from '../salesAggregate';
import type {AnalysisSource} from './types';

const captured='2026-12-10T15:00:00.000Z';
function build(rows:AnalysisSource[]=[],at=captured){return buildAnalysis(rows,[],[],at,at);}
const source:AnalysisSource[]=[
  {id:'sale',saleEndDate:'2026-11-01',salePrice:100},
  {id:'return',saleEndDate:'2026-11-30',salePrice:-25},
  {id:'missing-price',saleEndDate:'2026-11-30',salePrice:null},
  {id:'jst-boundary',saleEndDate:'2026-11-30T15:00:00.000Z',salePrice:50},
  {id:'future',saleEndDate:'2026-12-12',salePrice:90},
  {id:'deleted',saleEndDate:'2026-12-01',salePrice:1000,deletedAt:'2026-12-02T00:00:00Z'},
];

test('daily cumulative ends match established sales totals including signed returns and null-price basis',()=>{
  const data=cumulativeSales(build(source));
  const totals=buildMonthlyAggregates(normalizedCapturedSalesRecords(source,captured));
  assert.equal(data.months.length,6);
  for(const total of totals){
    const label=Number(total.yearMonth.slice(0,4))+'年'+Number(total.yearMonth.slice(5))+'月';
    assert.equal(data.months.find(month=>month.label===label)!.values.filter(value=>value!==null).at(-1),total.totalSales);
  }
  assert.equal(data.months[1].values[29],75);
  assert.equal(data.months[0].values[0],50);
  assert.equal(data.months[0].values[10],50);
  assert.equal(data.months[0].values[11],null);
});

test('zero-sale days carry totals while missing coverage and future days stay unavailable',()=>{
  const model=build([{id:'sale',saleEndDate:'2026-12-02',salePrice:120}]);
  const chart=cumulativeSales(model);
  assert.deepEqual(chart.months[0].values.slice(0,4),[0,120,120,120]);
  model.metadata.coverageStart='2026-11-02';
  model.metadata.coverageEnd='2026-12-05';
  const partial=cumulativeSales(model);
  assert(partial.months[1].values.every(value=>value===null));
  assert.equal(partial.months[0].values[4],120);
  assert.equal(partial.months[0].values[5],null);
  assert.equal(partial.current,null);
});

test('real calendar ends handle leap February, nonleap February and 30-day months',()=>{
  const leap=cumulativeSales(build([],'2028-02-29T00:00:00.000Z'));
  assert.equal(leap.months[0].values[28],0);
  assert.equal(leap.months[0].values[29],null);
  const normal=cumulativeSales(build([],'2027-02-28T00:00:00.000Z'));
  assert.equal(normal.months[0].values[27],0);
  assert.equal(normal.months[0].values[28],null);
  const december=cumulativeSales(build([],'2026-12-31T00:00:00.000Z'));
  assert.equal(december.months[1].values[29],0);
  assert.equal(december.months[1].values[30],null);
  assert.equal(december.prior,null);
});

test('actual JST rollover advances six-month anchor even when publication is stale',()=>{
  const model=build([],'2026-12-31T14:59:59.000Z');
  const before=cumulativeSales(model,'2026-12-31T14:59:59.000Z');
  const after=cumulativeSales(model,'2026-12-31T15:00:00.000Z');
  assert.equal(before.months[0].label,'2026年12月');
  assert.equal(before.day,31);
  assert.equal(after.months[0].label,'2027年1月');
  assert.equal(after.months[1].label,'2026年12月');
  assert.equal(after.day,1);
  assert(after.months[0].values.every(value=>value===null));
});

test('zero denominator stays unavailable and same-day average includes genuine zero months',()=>{
  const chart=cumulativeSales(build([{id:'sale',saleEndDate:'2026-12-01',salePrice:100}]));
  assert.equal(chart.current,100);
  assert.equal(chart.prior,0);
  assert.equal(chart.difference,100);
  assert.equal(chart.rate,null);
  assert.equal(chart.average,0);
});

test('sales query includes full six-month chart independently of selected detail period',()=>{
  const model=build(source);
  const result=queryAnalysis(model,{target:'sales',start:'2026-12-01',end:'2026-12-11'},undefined,captured);
  assert.equal(result.status,'ok');
  if(result.status!=='ok')throw Error('fixture query failed');
  assert.equal(result.summary.amount,50);
  assert.equal(result.cumulativeSales!.months[1].values[29],75);
  assert.deepEqual(result.cumulativeSales,cumulativeSales(model,captured));
  assert.equal(queryAnalysis(model,{target:'inventory'},undefined,captured).status,'ok');
});
