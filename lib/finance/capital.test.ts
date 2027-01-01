import test from 'node:test';
import assert from 'node:assert/strict';
import {capitalSeries} from './capital';
import type {Closing} from './closing';
import type {Flash} from './flash';
const c:Closing={month:'2026-10',asOf:'2026-10-31',income:0,assets:[['【流動資産】',230,[['売掛金',30],['商品',150,[['商品',150]]],['普通預金',50]]]],liabilities:[['流動負債',95,[['買掛金',10],['在庫買取未払金',20],['未払金',65]]]],equity:[]};
const ledger=[{month:c.month,revenue:100,costOfSales:20,operatingExpenses:10,netIncome:70}];
test('Trade amounts counted once, no generic liabilities, no cash',()=>{
 const p=capitalSeries([c],c.month,ledger,'fiscal')[1].point;
 assert.equal(p.amount,150);assert.equal(p.text,'1.50か月');
});
test('First term in full once, no invented standalone September or missing months',()=>{
 const fy={...c,month:'2026-09',asOf:'2026-09-30',confirmed:{label:'第1期',start:'2026-05-13',operating:10,revenue:800}};
 assert.equal(capitalSeries([fy,c],c.month,ledger,'annual')[1].point.average,150);
 assert.equal(capitalSeries([fy,c],fy.month,ledger,'month')[1].point.months,null);
 assert.equal(capitalSeries([c],c.month,[],'annual')[1].point.months,null);
});
test('Forecast uses both deltas without overwriting ledger',()=>{
 const f:Flash={month:c.month,asOf:c.asOf,revenue:120,cost:30,items:[],freight:{posted:0,base:[['2026-09',100,0]]},notes:[]};
 const p=capitalSeries([c],c.month,ledger,'fiscal',f)[1].point;
 assert.deepEqual([p.receivables,p.inventory,p.amount,p.average],[50,140,160,120]);
 assert.equal(capitalSeries([c],c.month,ledger,'month')[1].point.amount,150);
});
test('Partial, missing and zero revenue do not create ratios; negative working capital is retained',()=>{
 assert.equal(capitalSeries([{...c,asOf:'2026-10-20'}],c.month,ledger,'month')[0].point.text,'月途中');
 assert.equal(capitalSeries([c],c.month,[{...ledger[0],revenue:0}],'month')[1].point.months,null);
 assert.equal(capitalSeries([{...c,assets:[]}],c.month,ledger,'month')[0].point.amount,null);
 assert.equal(capitalSeries([{...c,assets:[['流動資産',5,[['商品',5]]]]}],c.month,ledger,'month')[1].point.text,'-0.25か月');
});
