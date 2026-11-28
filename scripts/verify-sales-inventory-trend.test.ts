import test from 'node:test';
import assert from 'node:assert/strict';
import { inventoryTrendValue, inventoryTrendLabel, inventoryTrendNote } from '../lib/inventory/salesInventoryTrend';
import { salesChart } from '../lib/inventory/salesChart';
import type { InventoryValue, InventoryValueView } from '../lib/inventory/inventoryValue';
import type { SalesTrendPoint } from '../lib/inventory/salesViewTypes';
const now = new Date('2026-11-28T06:23:40Z');
const snapshot = (asOf: string, month?: string): Extract<InventoryValueView,{status:'ok'}> => ({status:'ok',value:{total:11416710,asOf,month,source:'記録から復元'} as InventoryValue});

test('sales-report actuals fill only nine missing historical months at JST month end', async () => {
  const expected = [6711234,7363395,9484320,9525084,9983077,9152186,10807872,10051277,11516163];
  for (let index = 0; index < expected.length; index++) {
    const month = `2026-${String(index + 1).padStart(2,'0')}`;
    const result = await inventoryTrendValue(month,async()=>({status:'missing'}),now);
    assert.equal(result.total,expected[index]);
    assert.equal(result.source,'売上表の月末在庫金額');
    assert.equal(result.current,false);
    assert.equal(new Date(new Date(result.asOf!).getTime()+9*3600_000+1).toISOString().slice(0,10),`2026-${String(index+2).padStart(2,'0')}-01`);
  }
});

test('existing confirmed zero and different totals take priority; errors are never filled', async () => {
  for (const total of [0,12345]) {
    const value = { ...snapshot('2026-01-31T14:59:59.999Z','2026-01'), status:'ok' as const };
    if(value.status==='ok') value.value.total=total;
    const result=await inventoryTrendValue('2026-01',async()=>value,now);
    assert.equal(result.total,total);
    assert.equal(result.source,'記録から復元');
  }
  assert.deepEqual(await inventoryTrendValue('2026-01',async()=>({status:'error'}),now),{status:'error'});
  assert.deepEqual(await inventoryTrendValue('2026-01',async()=>{throw new Error('offline')},now),{status:'error'});
  assert.equal((await inventoryTrendValue('2026-01',async()=>snapshot('invalid','2026-01'),now)).status,'error');
});

test('unfilled report placeholders, other years, current and future months retain existing behavior', async () => {
  for(const month of ['2026-10','2026-11','2026-12','2025-01']) assert.deepEqual(await inventoryTrendValue(month,async()=>({status:'missing'}),now),{status:'missing'});
  const currentNow=new Date('2026-09-15T00:00:00Z');
  assert.deepEqual(await inventoryTrendValue('2026-09',async()=>({status:'missing'}),currentNow),{status:'missing'});
  assert.deepEqual(await inventoryTrendValue('2026-09',async()=>{throw new Error('must not load future')},new Date('2026-08-15T00:00:00Z')),{status:'missing'});
  assert.equal((await inventoryTrendValue('2026-10',async()=>snapshot('2026-10-31T14:59:59.999Z','2026-10'),now)).total,11416710);
  assert.equal((await inventoryTrendValue('2025-01',async()=>snapshot('2025-01-31T14:59:59.999Z','2025-01'),now)).total,11416710);
});
test('month-end keys, current freshness, future/error/missing remain distinct', async () => {
  const calls: (string|undefined)[]=[];
  const load = async (month?: string) => { calls.push(month); return month ? snapshot('2026-10-31T14:59:59.999Z', month) : snapshot('2026-11-28T06:23:39.388Z'); };
  assert.equal((await inventoryTrendValue('2026-10',load,now)).status,'ok');
  const current=await inventoryTrendValue('2026-11',load,now); assert.equal(current.current,true);
  assert.equal((await inventoryTrendValue('2026-12',load,now)).status,'missing');
  assert.deepEqual(calls,['2026-10',undefined]);
  for(const invalid of [snapshot('2026-10-31T14:59:59Z'),snapshot('2026-11-29T00:00:00Z'),snapshot('invalid')]) assert.equal((await inventoryTrendValue('2026-11',async()=>invalid,now)).status,'error');
  assert.equal((await inventoryTrendValue('2026-10',async()=>snapshot('2026-10-31T14:59:59Z','2026-09'),now)).status,'error');
  assert.equal((await inventoryTrendValue('2026-10',async()=>({status:'missing'}),now)).status,'missing');
  assert.equal((await inventoryTrendValue('2026-10',async()=>{throw Error('offline')},now)).status,'error');
});
test('inventory gaps never become zero; sales geometry is independent of inventory magnitudes',()=>{
  const point=(month:number,inventory:SalesTrendPoint['inventory']):SalesTrendPoint=>({year:2026,month,status:'ok',totalSales:100,totalGrossProfit:-10,inventory});
  const points=[point(8,{status:'ok',total:0,asOf:'2026-08-31T14:59:59Z'}),point(9,{status:'missing'}),point(10,{status:'ok',total:11399972,asOf:'2026-10-31T14:59:59Z',source:'記録から復元'}),point(11,{status:'ok',total:11416710,asOf:'2026-11-28T06:23:39Z',current:true})];
  const chart=salesChart(points);assert.equal((chart.inventoryPath.match(/M /g)||[]).length,2);assert.equal((chart.inventoryPath.match(/L /g)||[]).length,1);
  assert.equal(chart.salesPath,salesChart(points.map(p=>({...p,inventory:undefined}))).salesPath);
  assert.match(inventoryTrendLabel(points[2]),/2026\/10\/31 23:59 JST・記録から復元/);
  assert.match(inventoryTrendLabel(points[0]),/¥0/);assert.match(inventoryTrendLabel(points[1]),/データなし/);
  assert.match(inventoryTrendNote(points),/11\/28時点/);assert.match(inventoryTrendNote(points),/記録あり：2026\/8・2026\/10・2026\/11/);
});
