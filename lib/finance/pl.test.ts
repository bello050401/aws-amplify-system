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
import {monthlyKpis} from './pl';
test('Six single-month KPIs switch only the requested month to the saved estimate',()=>{
 const charts=monthlyKpis(s,m,f);
 assert.deepEqual(charts.map(x=>x.point?.label),['110円','70円','40円','36.4%','63.6%','36.4%']);
 assert.equal(charts[0].point?.delta,'+20円');
 assert.equal(charts[5].point?.delta,'-8.1pt');
 assert.ok(charts.every(x=>x.point?.flash&&!x.points[0].flash));
 assert.equal(monthlyKpis(s,m)[0].point?.value,90);
 assert.equal(monthlyKpis(s,m)[0].point?.delta,'');
 assert.equal(monthlyKpis(s,m,{...f,final:{date:'2026-12-10',evidence:'closed',revenue:90,cost:30,expenses:20}})[0].point?.flash,false);
});
test('Gaps and zero revenue do not draw spurious lines, ratios or deltas',()=>{
 const x={...s,ledger:{...s.ledger!,asOf:'2026-12-31',months:[{...l,month:'2026-12',revenue:0},l]}};
 const charts=monthlyKpis(x,'2026-12');
 assert.equal(charts[2].point?.value,-50);
 assert.ok(charts.every(c=>!c.point?.consecutive&&!c.point?.delta));
 assert.equal(charts[3].point?.y,null);
 assert.equal(charts[0].point?.label,'0円');
 assert.equal(monthlyKpis(x,'2026-09')[0].point,undefined);
});

import {checkedHistory} from './pl';
test('Historical references preserve missing KPIs and yield to monthly MF records',()=>{
 const old={month:'2022-01',revenue:1234,cost:null,op:null};
 const data=checkedHistory([old,{...old,month:'2023-09',cost:234}]);
 assert.throws(()=>checkedHistory([old,old]));
 const charts=monthlyKpis(s,'2022-01',undefined,data);
 assert.deepEqual(charts.map(c=>c.point?.value),[1234,null,null,null,null,null]);
 assert.equal(charts[1].points[1].value,1000);
 assert.equal(charts[0].points[1].consecutive,false);
 const mix={...s,managementKpis:{source:{label:'test',url:'',observedAt:'',sheet:'KPI'},months:[{month:l.month,entity:'corporate' as const,revenue:200,grossProfit:120,operatingIncome:30}]}};
 const c=monthlyKpis(mix,l.month,undefined,data)[0];
 assert.equal(c.point?.source,'MF帳簿');
 assert.equal(c.point?.value,l.revenue);
 assert.equal(c.points.length,4);
});
