import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseSnapshot,type FinanceSnapshot,type ConfirmedFiscalStatement,type EquityOpening} from './model';
import {mergeFiscalEvidence,mergeManagementKpis} from './merge';
import {annualOptions,annualStatementView,annualStatements,confirmedPlRows,equityTrend,bankSegments} from './presentation';
import {saveFinance} from './persistence';
const source={label:'Synthetic closing statements',documentId:'synthetic-document',observedAt:'2026-12-17T00:00:00Z'};
const statement:ConfirmedFiscalStatement={id:'first',label:'第1期',start:'2026-05-13',end:'2026-09-30',source,profitAndLoss:{revenue:1000,costOfSales:400,grossProfit:600,operatingExpenses:300,operatingIncome:300,nonOperatingNet:20,ordinaryIncome:320,extraordinaryNet:-10,incomeBeforeTax:310,incomeTax:60,netIncome:250},balanceSheet:{assets:900,liabilities:150,equity:750,capital:500}};
const opening:EquityOpening={date:'2026-05-13',equity:500,basis:'inferred',note:'Synthetic inference from closing capital; opening ledger unverified',source};
const base:FinanceSnapshot={schemaVersion:1,asOf:'2026-12-17',source:{label:'Synthetic bank',url:'https://accounting.moneyforward.com/',observedAt:'2026-12-17T00:00:00Z',syncedAt:null},bankAccounts:[{id:'synthetic',label:'Synthetic',balance:10}],bankMonthEnds:[],ledger:{asOf:'2026-12-16',source:'Synthetic monthly books',months:[{month:'2026-10',revenue:10,costOfSales:2,operatingExpenses:2,netIncome:4}],balanceSheets:[{month:'2026-10',assets:950,liabilities:150,equity:800},{month:'2026-11',assets:960,liabilities:150,equity:810},{month:'2026-12',assets:1000,liabilities:150,equity:850}]}};
const snapshot=():FinanceSnapshot=>({...structuredClone(base),fiscalStatements:[structuredClone(statement)],equityOpening:structuredClone(opening)});
const current=(snapshot:FinanceSnapshot)=>({version:'v',record:{version:'v',snapshot}});
const today='2026-12-17';
test('old v1 and source-backed fiscal evidence roundtrip without creating monthly entries',()=>{
 assert.deepEqual(parseSnapshot(base,today),base);
 const parsed=parseSnapshot(snapshot(),today);assert.deepEqual(parsed,snapshot());assert.deepEqual(parsed.ledger,base.ledger);
 parsed.fiscalStatements![0].source.label='Changed clone';assert.equal(statement.source.label,source.label);
});
test('fiscal evidence rejects every broken PL/BS equation, unsafe amount, malformed date, overlap and unknown field',()=>{
 const candidates:unknown[]=[];
 for(const key of Object.keys(statement.profitAndLoss) as (keyof ConfirmedFiscalStatement['profitAndLoss'])[]){
  const value=structuredClone(statement);value.profitAndLoss[key]+=1;candidates.push(value);
 }
 for(const key of ['assets','liabilities','equity'] as const){const value=structuredClone(statement);value.balanceSheet[key]+=1;candidates.push(value);}
 candidates.push({...statement,start:'2026-02-30'},{...statement,start:'2027-01-01'},{...statement,end:'2027-09-30'},{...statement,start:'2024-01-01'},{...statement,unexpected:'private'}, {...statement,profitAndLoss:{...statement.profitAndLoss,netIncome:0.5}}, {...statement,balanceSheet:{...statement.balanceSheet,capital:-1}}, {...statement,source:{...source,documentId:''}}, {...statement,source:{...source,observedAt:'2099-01-01T00:00:00Z'}}, {...statement,source:{...source,url:'http://example.com'}}, {...statement,source:{...source,privateAttachment:'raw'}});
 for(const candidate of candidates)assert.throws(()=>parseSnapshot({...base,fiscalStatements:[candidate]},today));
 for(const invalid of [[],[statement,statement],[statement,{...statement,id:'overlap',start:'2026-09-01'}],undefined])assert.throws(()=>parseSnapshot({...base,fiscalStatements:invalid},today));
 assert.throws(()=>parseSnapshot({...snapshot(),equityOpening:{...opening,basis:'actual'}},today));assert.throws(()=>parseSnapshot({...snapshot(),equityOpening:{...opening,date:'2026-06-01'}},today));
});
test('same-date contradictory official balances reject early while agreeing closing sources coexist',()=>{
 const value=snapshot();value.ledger!.balanceSheets.push({month:'2026-09',assets:901,liabilities:151,equity:750});
 assert.throws(()=>parseSnapshot(value,today),/FISCAL_STATEMENT_BALANCE_CONFLICT/);
 value.ledger!.balanceSheets.at(-1)!.assets=900;value.ledger!.balanceSheets.at(-1)!.liabilities=150;assert.doesNotThrow(()=>parseSnapshot(value,today));
 const confirmed={...base,equityOpening:{date:'2026-10-31',equity:999,basis:'confirmed' as const,note:'Synthetic verified opening',source}};assert.throws(()=>parseSnapshot(confirmed,today),/EQUITY_OPENING_CONFLICT/);
});
test('conditional merge is idempotent, preserves monthly/reference evidence and rejects source or value conflicts',()=>{
 const input=current(structuredClone(base));const before=JSON.stringify(input);
 const merged=mergeFiscalEvidence(input,[statement],opening,today);assert.equal(merged.expectedVersion,'v');assert.deepEqual(merged.snapshot,snapshot());assert.equal(JSON.stringify(input),before);
 assert.deepEqual(mergeFiscalEvidence(current(merged.snapshot),[statement],opening,today),merged);
 assert.throws(()=>mergeFiscalEvidence({...input,version:'stale'},[statement],opening,today),/INVALID_FINANCE_VIEW/);
 assert.throws(()=>mergeFiscalEvidence(current(merged.snapshot),[{...statement,source:{...source,label:'Changed evidence'}}],opening,today),/FISCAL_STATEMENT_CONFLICT/);
 assert.throws(()=>mergeFiscalEvidence(current(merged.snapshot),[{...statement,id:'duplicate'}],opening,today),/PERIOD_CONFLICT/);
 assert.throws(()=>mergeFiscalEvidence(current(merged.snapshot),[statement],{...opening,equity:501},today),/EQUITY_OPENING_CONFLICT/);
 const addendum={source:{label:'Synthetic management',url:'https://drive.google.com/open?id=1F8jaFLQubVt7z1R2H-ALJzNf_85iiLmC',observedAt:source.observedAt,sheet:'Synthetic'},months:[{month:'2026-01',entity:'individual' as const,revenue:1,grossProfit:1,operatingIncome:1}]};
 const reference=mergeManagementKpis(current(merged.snapshot),addendum,today);assert.deepEqual(reference.snapshot.fiscalStatements,[statement]);assert.deepEqual(reference.snapshot.equityOpening,opening);
 const back=mergeFiscalEvidence(current(reference.snapshot),[statement],opening,today);assert.deepEqual(back.snapshot.managementKpis,addendum);
});
test('confirmed short first period remains explicit without entering monthly aggregates',()=>{
 const value=snapshot(),option=annualOptions(value).find(option=>option.id==='statement:first');assert.ok(option);assert.match(option.label,/第1期・確定決算.*2026-05-13〜2026-09-30/);
 const view=annualStatementView(value,'statement:first');assert.equal(view.status,'確定決算');assert.equal(view.total?.netIncome,250);assert.equal(view.balanceSheet?.equity,750);assert.equal(view.start,'2026-05-13');assert.equal(view.missingMonths.length,0);assert.equal(confirmedPlRows(statement).length,11);
 assert.equal(annualStatements(value,'2025').total,undefined);assert.equal(annualStatements(value,'2026').total,undefined);assert.deepEqual(value.ledger,base.ledger);
 assert.throws(()=>annualStatementView(value,'statement:absent'),/UNKNOWN_FISCAL_STATEMENT/);
 value.fiscalStatements![0].start='2025-10-01';delete value.equityOpening;
 const exact=annualStatements(value,'2025');assert.equal(exact.total?.revenue,1000);assert.equal(exact.confirmed?.id,'first');assert.equal(annualOptions(value).filter(option=>option.id==='statement:first').length,0);
});
test('equity history separates inferred start, gaps and dated official points without duplicate closes',()=>{
 const value=snapshot(),points=equityTrend(value);assert.deepEqual(points.filter(point=>point.basis==='inferred').map(point=>[point.date,point.equity]),[['2026-05-13',500]]);
 assert.deepEqual(points.filter(point=>point.equity!==null&&point.basis!=='inferred').map(point=>[point.date,point.equity]),[['2026-09-30',750],['2026-10-31',800],['2026-11-30',810],['2026-12-16',850]]);
 assert.deepEqual(points.filter(point=>point.equity===null).map(point=>point.date),['2026-05-31','2026-06-30','2026-07-31','2026-08-31']);
 const segments=bankSegments(points.map(point=>({date:point.date,balance:point.basis==='inferred'?null:point.equity,current:false})));assert.equal(segments.length,1);assert.equal(segments[0].length,4);assert.equal(segments[0][0].date,'2026-09-30');
 value.ledger!.balanceSheets.push({month:'2026-09',assets:900,liabilities:150,equity:750});assert.equal(equityTrend(value).filter(point=>point.date==='2026-09-30').length,1);
 const lagging=snapshot();lagging.ledger={asOf:'2026-06-30',source:'Synthetic lagging source',months:[],balanceSheets:[]};const trend=equityTrend(lagging);assert.ok(trend.some(point=>point.date==='2026-08-31'&&point.equity===null));assert.equal(trend.at(-1)?.date,'2026-09-30');
 assert.deepEqual(equityTrend(base),[]);
});
test('new evidence survives history/current conditional persistence and stale writes cannot replace it',async()=>{
 const merged=mergeFiscalEvidence(current(base),[statement],opening,today),writes:{key:string;record:unknown;condition:unknown}[]=[];
 const storage={read:async()=>({record:{version:'v',snapshot:base,importedAt:source.observedAt,importedBy:'admin'},etag:'etag'}),put:async(key:string,record:unknown,condition:unknown)=>{writes.push({key,record,condition});}};
 const saved=await saveFinance(storage,'v',merged.snapshot,'admin');assert.deepEqual(saved.snapshot,snapshot());assert.equal(writes.length,2);assert.match(writes[0].key,/history/);assert.deepEqual(writes[0].condition,{create:true});assert.deepEqual(writes[1].condition,{etag:'etag'});
 await assert.rejects(saveFinance(storage,'stale',merged.snapshot,'admin'),/VERSION_CONFLICT/);assert.equal(writes.length,2);
});
