import assert from 'node:assert/strict';
import {test} from 'node:test';
import {wholesaleCumulative} from './wholesaleCumulative';

const points=[
  {date:'2026-11-28',sales:10000,cost:4000},
  {date:'2026-11-29',sales:0,cost:0},
  {date:'2026-11-30',sales:5000,cost:2000},
  {date:'2026-12-01',sales:-2000,cost:-1000},
];
test('accumulates selected period across month boundaries, keeps zero days flat and refunds signed',()=>{
  const chart=wholesaleCumulative(points);
  assert.deepEqual(chart.cumulative.map(p=>[p.sales,p.cost]),[[10000,4000],[10000,4000],[15000,6000],[13000,5000]]);
  assert.equal(chart.cumulative[0].date,'2026-11-28');
  assert.equal(chart.y(10000),chart.y(chart.cumulative[1].sales!));
  assert.equal(chart.max,15000,'scale uses cumulative peak, not largest daily value');
  assert(Math.abs((chart.baseline-chart.y(10000))-(chart.baseline-chart.y(5000))*2)<1e-9,'both series use a common yen scale');
  assert.match(chart.path('sales'),/^M[^ ]+( L[^ ]+){3}$/);
  assert.deepEqual(points[3],{date:'2026-12-01',sales:-2000,cost:-1000},'daily values stay unchanged');
});
test('unknown amounts propagate forward independently without reconnecting lines',()=>{
  const chart=wholesaleCumulative([
    {date:'a',sales:10,cost:5},{date:'b',sales:null,cost:2},
    {date:'c',sales:20,cost:null},{date:'d',sales:0,cost:1},
  ]);
  assert.deepEqual(chart.cumulative.map(p=>[p.sales,p.cost]),[[10,5],[null,7],[null,null],[null,null]]);
  assert.equal(chart.path('sales').split(' ').length,1);
  assert.equal(chart.path('cost').split(' ').length,2);
});
test('empty, all unknown, zero, negative and single-day periods produce valid coordinates',()=>{
  for(const rows of [[],[{date:'a',sales:null,cost:null}],[{date:'a',sales:0,cost:0}],[{date:'a',sales:-100,cost:20}]]){
    const chart=wholesaleCumulative(rows);
    assert(Number.isFinite(chart.baseline));
    assert(Number.isFinite(chart.x(0)));
    assert(!/NaN|Infinity/.test(chart.path('sales')+chart.path('cost')));
    assert.equal(chart.cumulative.length,rows.length);
  }
  assert.equal(wholesaleCumulative([{date:'a',sales:1,cost:1}]).x(0),353);
  assert.equal(wholesaleCumulative([{date:'a',sales:null,cost:null}]).path('sales'),'');
});
