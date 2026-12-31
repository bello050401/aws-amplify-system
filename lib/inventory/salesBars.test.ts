import {test} from 'node:test';
import assert from 'node:assert/strict';
import {salesBars,barDetail} from './salesBars';
const rows=Array.from({length:24},(_,i)=>({yearMonth:new Date(Date.UTC(2024,i,1)).toISOString().slice(0,7),totalSales:100*(i+1)}));
test('half years and annual sales are sums of the same monthly actuals',()=>{
  const bars=salesBars(rows,'2025-12','2026-01-01T01:00:00Z');
  assert.deepEqual(bars.halves.map(b=>b.total),[2100,5700,9300,12900]);
  assert.deepEqual(bars.years.map(b=>b.total),[7800,22200]);
  assert.ok([...bars.halves,...bars.years].every(b=>!b.incomplete));
});
test('partial years use only available actuals up to the selected month or snapshot in JST',()=>{
  const b=salesBars(rows.slice(10),'2025-11','2025-05-31T16:00:00Z');
  assert.deepEqual(b.halves.map(v=>v.total),[2300,9300]);
  assert.ok(b.halves.every(v=>v.incomplete));
  assert.match(barDetail(b.years[0]),/11〜12月（期間途中）/);
  assert.equal(salesBars(rows,'2024-02','2025-05-01T00:00:00Z').years[0].total,300);
  assert.deepEqual(salesBars([],'2025-12','2025-05-01T00:00:00Z').years,[]);
});
test('empty months within a published snapshot count as zero',()=>{
  const b=salesBars([rows[0]],'2024-12','2025-02-01T00:00:00Z');
  assert.deepEqual(b.halves.map(v=>v.total),[100,0]);
  assert.equal(b.years[0].total,100);
});
