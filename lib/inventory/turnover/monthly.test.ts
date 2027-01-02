import {flashSummaries} from './savedFlash';
import type {Flash} from '../../finance/flash';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {monthlyReport,distribution,monthNumber,monthKey,type Report} from './monthly';

const items=[{name:'チェア',salePrice:100,purchasePrice:30},{name:'ソファ',salePrice:20,purchasePrice:50}];
const report:Report={...monthlyReport('2024-02',items,{total:140},{total:340},29),current:'2027-01',first:'2022-11',different:false,fallback:false};
test('two turnover denominators use the same monthly average at cost',()=>{
 assert.equal(report.average,240);
 assert.equal(report.costMonths,3);
 assert.equal(report.salesMonths,2);
 assert.equal(report.totals.profit,40);
 assert.equal(report.days,29);
 assert.equal(monthKey(monthNumber('2027-01')-1),'2026-12');
});
test('partial month adjusts only the rate, never the real sales',()=>{
 const r=monthlyReport('2026-04',items,{total:240},{total:240},10);
 assert.equal(r.costMonths,1);
 assert.equal(r.salesMonths,2/3);
 assert.equal(r.totals.sales,120);
});
test('loss stays in net, positive shares only in donut',()=>{
 const d=distribution(report,'profit');
 assert.equal(d.positive,70);
 assert.equal(d.negative,true);
 assert.equal(d.rows[0].label,'ダイニングチェア');
 assert.equal(d.rows[1].profit,-30);
 for(const k of ['sales','profit','count','cost'] as const)assert.equal(report.rows.reduce((a,r)=>a+r[k],0),report.totals[k]);
});
test('unavailable stock, empty months and unknown prices are explicit',()=>{
 assert.equal(monthlyReport('2026-11',items,null,{total:120},30).salesMonths,null);
 assert.equal(monthlyReport('2026-11',[],{total:120},{total:120},30).costMonths,null);
 const r=monthlyReport('2026-12',[{salePrice:null,purchasePrice:null}],null,null,31);
 assert.equal(r.totals.missingSales,1);assert.equal(r.totals.missingCost,1);assert.equal(r.rows[0].label,'未分類');
});
test('known assignment wins over inferred title',()=>{
 const result=monthlyReport('2026-12',[{...items[0],category:'work-chair'}],null,null,31);
 assert.equal(result.rows[0].label,'ワークチェア');
});
test('only show saved open month-end estimates, separate from actual totals',()=>{
 const row:Flash={month:'2026-12',asOf:'2026-12-31',revenue:110,cost:40,items:[['給与',30,20,40,'見込']],freight:{posted:0,base:[['2026-10',90,0]]},notes:[]};
 assert.deepEqual(flashSummaries([{...row,asOf:'2026-12-30'},row,{...row,final:{date:'2027-01-15',evidence:'closed',cost:40,expenses:30,revenue:110}}],'2027-01'),[{month:row.month,date:row.asOf,revenue:110,gross:70,expenses:30,profit:40,min:30,max:50}]);
 assert.deepEqual(flashSummaries([row],'2026-11'),[]);
});
