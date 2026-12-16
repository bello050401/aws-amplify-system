import assert from 'node:assert/strict';
import {test} from 'node:test';
import {bankTrend,type FinanceSnapshot} from './model';
import {bankSegments,cumulativeProfitAndLoss,fiscalYearStart,plRows,previousMonth,referenceKpiRows,statementMonth,statementMonths,statementPeriod} from './presentation';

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

function syntheticSnapshot(months:string[]):FinanceSnapshot{
 return {schemaVersion:1,asOf:'2026-12-16',source:{label:'Synthetic MF',url:'https://accounting.moneyforward.com/home',observedAt:'2026-12-16T12:00:00+09:00',syncedAt:null},bankAccounts:[{id:'bank',label:'Synthetic',balance:0}],bankMonthEnds:[],ledger:{asOf:'2026-12-16',source:'Synthetic official',months:months.map(month=>({month,revenue:100,costOfSales:30,operatingExpenses:20,netIncome:40})),balanceSheets:[{month:'2026-11',assets:100,liabilities:60,equity:40},{month:'2026-12',assets:150,liabilities:70,equity:80}]}};
}

test('month picker includes every 2026 calendar month even where source data is missing',()=>{
 const snapshot=syntheticSnapshot(['2026-10','2026-11','2026-12']);
 assert.deepEqual(statementMonths(snapshot),Array.from({length:12},(_,i)=>`2026-${String(i+1).padStart(2,'0')}`));
 assert.equal(statementMonth(snapshot,'2026-01').official,undefined);
 assert.equal(statementMonth(snapshot,'2026-01').balanceSheet,undefined);
 assert.deepEqual(statementMonths({...snapshot,asOf:'2026-03-09',ledger:{...snapshot.ledger!,asOf:'2026-03-09'}}),['2026-01','2026-02','2026-03']);
});

test('a newer bank observation never invents a future full financial month or BS date',()=>{
 const snapshot={...syntheticSnapshot(['2026-12']),asOf:'2027-01-10'};
 assert.equal(statementMonths(snapshot).at(-1),'2026-12');
 assert.equal(statementMonth(snapshot,'2026-12').period.end,'2026-12-16');
 assert.equal(statementMonth(snapshot,'2026-12').period.partial,true);
 assert.equal(statementMonths({...snapshot,ledger:null}).at(-1),'2027-01');
 assert.equal(statementMonth({...snapshot,ledger:null},'2027-01').balanceSheet,undefined);
 assert.equal(statementMonth({...snapshot,ledger:null},'2027-01').period.end,'2027-01-10');
});

test('October fiscal boundaries: January belongs to prior October; September ends it and October resets',()=>{
 assert.equal(fiscalYearStart('2026-01'),'2025-10');
 assert.equal(fiscalYearStart('2026-09'),'2025-10');
 assert.equal(fiscalYearStart('2026-10'),'2026-10');
 const months=['2025-10','2025-11','2025-12',...Array.from({length:12},(_,i)=>`2026-${String(i+1).padStart(2,'0')}`)];
 const snapshot=syntheticSnapshot(months);
 const january=cumulativeProfitAndLoss(snapshot,'2026-01');
 assert.equal(january.total?.revenue,400);
 assert.equal(january.period.start,'2025-10-01');
 assert.equal(cumulativeProfitAndLoss(snapshot,'2026-09').total?.revenue,1200);
 assert.equal(cumulativeProfitAndLoss(snapshot,'2026-10').total?.revenue,100);
 assert.equal(cumulativeProfitAndLoss(snapshot,'2026-12').total?.revenue,300);
});

test('January-only or holes do not fabricate fiscal totals; real official zero remains complete',()=>{
 const january=cumulativeProfitAndLoss(syntheticSnapshot(['2026-01']),'2026-01');
 assert.deepEqual(january.missingMonths,['2025-10','2025-11','2025-12']);
 assert.equal(january.total,undefined);
 assert.equal(january.complete,false);
 const snapshot=syntheticSnapshot(['2026-10','2026-12']);
 assert.deepEqual(cumulativeProfitAndLoss(snapshot,'2026-12').missingMonths,['2026-11']);
 const zero=syntheticSnapshot(['2026-10']);
 zero.ledger!.months[0]={month:'2026-10',revenue:0,costOfSales:0,operatingExpenses:0,netIncome:0};
 assert.equal(cumulativeProfitAndLoss(zero,'2026-10').total?.revenue,0);
 assert.equal(cumulativeProfitAndLoss(zero,'2026-10').complete,true);
});

test('partial December uses December16 cutoff against prior full November, BS remains one month stock',()=>{
 const snapshot=syntheticSnapshot(['2026-10','2026-11','2026-12']);
 const selected=statementMonth(snapshot,'2026-12');
 assert.equal(selected.period.end,'2026-12-16');
 assert.equal(selected.period.partial,true);
 assert.equal(selected.previousPeriod.end,'2026-11-30');
 assert.equal(selected.previousPeriod.partial,false);
 assert.deepEqual(selected.balanceSheet,{month:'2026-12',assets:150,liabilities:70,equity:80});
 const cumulative=cumulativeProfitAndLoss(snapshot,'2026-12');
 assert.equal(cumulative.period.start,'2026-10-01');
 assert.equal(cumulative.period.end,'2026-12-16');
 assert.equal(cumulative.period.partial,true);
 assert.equal('assets' in cumulative.total!,false);
});

test('reference three KPIs never become official PL, BS or fiscal totals; later official values take priority without removing evidence',()=>{
 const snapshot=syntheticSnapshot(['2026-10','2026-11','2026-12']);
 snapshot.managementKpis={source:{label:'Synthetic',url:'https://drive.google.com/open?id=synthetic',observedAt:'2026-12-17T00:00:00Z',sheet:'Synthetic'},months:[{month:'2026-01',entity:'individual',revenue:500,grossProfit:90,operatingIncome:10}]};
 const selected=statementMonth(snapshot,'2026-01');
 assert.equal(selected.official,undefined);
 assert.equal(selected.balanceSheet,undefined);
 assert.deepEqual(referenceKpiRows(selected.reference).map(row=>row.value),[500,90,10]);
 assert.ok(plRows(selected.official).every(row=>row.value===undefined));
 assert.equal(cumulativeProfitAndLoss(snapshot,'2026-01').total,undefined);
 snapshot.ledger!.months.push({month:'2026-01',revenue:600,costOfSales:200,operatingExpenses:100,netIncome:150});
 assert.equal(statementMonth(snapshot,'2026-01').official?.revenue,600);
 assert.equal(statementMonth(snapshot,'2026-01').reference?.revenue,500);
 assert.equal(cumulativeProfitAndLoss(snapshot,'2026-01').total,undefined);
});

test('unsafe aggregate arithmetic fails explicitly rather than returning a rounded monetary total',()=>{
 const snapshot=syntheticSnapshot(['2026-10','2026-11']);
 snapshot.ledger!.months.forEach(month=>{month.revenue=Number.MAX_SAFE_INTEGER;});
 assert.throws(()=>cumulativeProfitAndLoss(snapshot,'2026-11'),/UNSAFE_FINANCE_TOTAL/);
});
