import test from 'node:test';
import assert from 'node:assert/strict';
import {forecastBS} from './forecastBS';
import {sum,type Closing} from './closing';
import type {Flash} from './flash';
const c:Closing={month:'2026-12',asOf:'2026-12-31',assets:[['【流動資産】',200,[['商品',200]]]],liabilities:[['流動負債',80,[['未払金',80]]]],equity:[['株主資本',120,[['資本金',120]]]],income:35};
const pl={month:c.month,revenue:100,costOfSales:40,operatingExpenses:20,netIncome:38};
const f:Flash={month:c.month,asOf:'2027-01-01',revenue:120,cost:50,items:[['経費',45,40,55,'仮']],notes:[],freight:{base:[['2026-11',100,0]],posted:0}};
test('BS applies operating delta once and preserves other income and MF source',()=>{
 const original=structuredClone(c);
 const v=forecastBS(c,pl,f)!;
 assert.deepEqual([v.delta,v.low,v.high,v.closing.income],[-15,95,110,20]);
 assert.deepEqual([sum(v.closing.assets),sum(v.closing.liabilities),sum(v.closing.equity)],[210,105,105]);
 assert.deepEqual(c,original);
});
test('No projection on partial, mismatched, closed or early data',()=>{
 assert.equal(forecastBS({...c,asOf:'2026-12-30'},pl,f),null);
 assert.equal(forecastBS(c,{...pl,month:'2026-11'},f),null);
 assert.equal(forecastBS(c,pl,{...f,asOf:'2026-12-22'}),null);
 assert.equal(forecastBS(c,pl,{...f,final:{date:'2027-02-01',evidence:'closed',revenue:100,cost:40,expenses:20}}),null);
});
import {ratios,percent} from './ratios';
test('quick ratio includes incremental receivables once, excludes inventory and uses projected current liabilities',()=>{
 const base:Closing={...c,assets:[['流動資産',200,[['現金及び預金',40],['売掛金',60],['商品',100]]]]};
 const v=forecastBS(base,pl,f)!;
 const quick=ratios(v.closing,v.receivableAdjustment)[2];
 assert.deepEqual([quick.n,quick.d,percent(quick.value)],[120,105,'114.3%']);
 assert.equal(percent(ratios(base)[2].value),'125.0%');
});
import {equityTrend} from './presentation';
import type {FinanceSnapshot} from './model';
test('equity trend replaces interim observation with forecast and restores actual at close',()=>{
 const s={asOf:'2026-12-30',equityOpening:{date:'2026-12-01',equity:42,source:{label:'opening'},basis:'inferred'},ledger:{months:[pl],asOf:'2026-12-30',source:'MF',balanceSheets:[{month:c.month,equity:120}]}} as FinanceSnapshot;
 const final={...f,final:{date:'2027-01-01',evidence:'close',revenue:120,cost:50,expenses:45}};
 const points=equityTrend(s,[f],[c]);
 assert.equal(points.length,2);
 assert.deepEqual(points.map(p=>[p.date,p.basis,p.equity]),[['2026-12-01','inferred',42],['2026-12-31','forecast',105]]);
 assert.equal(equityTrend(s,[final],[c]).at(-1)?.equity,120);
 assert.equal(equityTrend(s,[final],[]).at(-1)?.equity,null);
 assert.equal(equityTrend(s).at(-1)?.basis,'observed');
});
