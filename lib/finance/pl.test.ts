import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPL,kpi,checkedDetails,type Detail} from './pl';
import type {Flash} from './flash';
import type {FinanceSnapshot} from './model';
const d:Detail={month:'2026-10',sales:100,returns:10,opening:30,purchases:20,discount:5,closing:15,other:2,interest:3,expenses:{給与:12,家賃:8},extra:0,loss:0,tax:4};
const l={month:d.month,revenue:90,costOfSales:30,operatingExpenses:20,netIncome:35};
const m='2026-11';
const s={ledger:{balanceSheets:[],asOf:'2026-11-28',months:[l,{...l,month:m}]}} as unknown as FinanceSnapshot;
const ds=[d,{...d,month:m}];
const f:Flash={month:m,asOf:'2026-11-30',revenue:110,cost:40,items:[['給与',30,20,40,'見込']],freight:{posted:0,base:[['2026-10',90,0]]},notes:[]};
test('PL reconciles signed returns, expenses, stock and interest, both spans',()=>{
 const a=buildPL(s,ds,m,false)!;
 assert.deepEqual([a.start,a.end,a.full,a.gross,a.op,a.net],['2026-10-01','2026-11-28',true,120,80,70]);
 assert.equal(a.rows.find(x=>x.label==='経常利益')?.value,78);
 assert.equal(buildPL(s,ds,m,true)?.net,35);
});
test('Saved flash replaces exactly one month, range shifts by prior operating income',()=>{
 const b=buildPL(s,ds,m,false,f)!;
 assert.deepEqual([b.end,b.revenue,b.cost,b.expenses,b.net,b.range],['2026-11-30',200,70,50,70,[70,90]]);
 assert.deepEqual(buildPL(s,ds,m,true,f)?.range,[30,50]);
 assert.equal(buildPL(s,ds,m,false,{...f,final:{date:'2026-12-10',revenue:90,cost:30,expenses:20,evidence:'close'}})?.flash,false);
 assert.equal(buildPL(s,ds,m,false)?.revenue,180);
});
test('Mismatch or missing month cannot produce fabricated detail or cumulative totals',()=>{
 assert.equal(buildPL(s,[{...d,interest:0}],d.month,true)?.full,false);
 assert.throws(()=>checkedDetails([d,d],[l]));
 assert.equal(buildPL(s,ds,'2026-12',false),null);
 assert.equal(kpi({...buildPL(s,ds,m,true)!,revenue:0})[1][1],'—');
});
