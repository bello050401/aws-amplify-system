import assert from 'node:assert/strict';
import {test} from 'node:test';
import {bankTrend,type FinanceSnapshot} from './model';
import {bankSegments,plRows,previousMonth,statementPeriod} from './presentation';

test('bank lines stop at missing observations and keep real zero / negative amounts',()=>{
 const points=[100,null,0,-10,null,30].map((balance,index)=>({date:`2026-0${index+1}-30`,balance,current:index===5}));
 const segments=bankSegments(points);
 assert.deepEqual(segments.map(segment=>segment.map(point=>[point.index,point.balance])),[[[0,100]],[[2,0],[3,-10]],[[5,30]]]);
 assert.deepEqual(bankSegments(points.map(point=>({...point,balance:null}))),[]);
});
test('bank current observation uses actual asOf, with previous calendar month immediately before it',()=>{
 const snapshot={asOf:'2026-12-17',bankAccounts:[{balance:40}],bankMonthEnds:[{date:'2026-11-30',balance:30}]} as FinanceSnapshot;
 const points=bankTrend(snapshot);
 assert.deepEqual(points.slice(-2),[{date:'2026-11-30',balance:30,current:false},{date:'2026-12-17',balance:40,current:true}]);
 assert.equal(bankSegments(points).at(-1)?.length,2);
 assert.equal(previousMonth('2026-12'),'2026-11');
 assert.equal(previousMonth('2027-01'),'2026-12');
});
test('periods distinguish prior full month, partial current month and completed leap month',()=>{
 assert.deepEqual(statementPeriod('2026-12','2026-12-17'),{start:'2026-12-01',end:'2026-12-17',partial:true,label:'2026-12-01〜2026-12-17（途中）',balanceLabel:'2026-12-17 時点（途中）'});
 assert.equal(statementPeriod('2026-11','2026-12-17').label,'2026-11-01〜2026-11-30（月間）');
 assert.equal(statementPeriod('2024-02','2024-02-29').partial,false);
 assert.equal(statementPeriod('2024-02','2024-02-29').end,'2024-02-29');
});
test('PL uses saved components and net income, preserving missing prior data',()=>{
 assert.deepEqual(plRows({month:'2026-12',revenue:1000,costOfSales:400,operatingExpenses:700,netIncome:-80}).map(row=>row.value),[1000,400,600,700,-100,-80]);
 assert.equal(plRows(undefined).length,6);
 assert.ok(plRows(undefined).every(row=>row.value===undefined));
});
