import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseSnapshot,type FinanceSnapshot,type ManagementKpis} from './model';
import {mergeManagementKpis} from './merge';

// Synthetic arithmetic only; no company balances or workbook values.
const reference:ManagementKpis={source:{label:'Synthetic historical workbook',url:'https://drive.google.com/open?id=1F8jaFLQubVt7z1R2H-ALJzNf_85iiLmC',observedAt:'2026-12-17T12:00:00+09:00',sheet:'Synthetic'},months:[{month:'2026-01',entity:'individual',revenue:100,grossProfit:40,operatingIncome:-5},{month:'2026-05',entity:'incorporation',revenue:200,grossProfit:60,operatingIncome:0,note:'設立月のため、法人名義の月末銀行残高・売掛金不明'},{month:'2026-06',entity:'corporate',revenue:300,grossProfit:80,operatingIncome:10}]};
const snapshot:FinanceSnapshot={schemaVersion:1,asOf:'2026-12-16',source:{label:'Synthetic MF',url:'https://accounting.moneyforward.com/home',observedAt:'2026-12-16T12:00:00+09:00',syncedAt:null},bankAccounts:[{id:'a',label:'Synthetic bank',balance:100}],bankMonthEnds:[{date:'2026-11-30',balance:80,source:'Synthetic bank month-end'}],ledger:{asOf:'2026-12-16',source:'Synthetic ledger',months:[{month:'2026-12',revenue:900,costOfSales:400,operatingExpenses:300,netIncome:100}],balanceSheets:[{month:'2026-12',assets:100,liabilities:40,equity:60}]}};

test('old v1 snapshot remains unchanged; reference addendum keeps provenance, actual zero and May uncertainty',()=>{
 assert.deepEqual(parseSnapshot(snapshot,'2026-12-17'),snapshot);
 const result=parseSnapshot({...snapshot,managementKpis:reference},'2026-12-17');
 assert.deepEqual(result.managementKpis,reference);
 assert.equal(result.managementKpis!.months[1].operatingIncome,0);
 assert.equal(result.managementKpis!.months[1].note,reference.months[1].note);
 assert.deepEqual(result.ledger,snapshot.ledger);
 result.managementKpis!.months[0].revenue=999;
 assert.equal(reference.months[0].revenue,100);
});

test('reference schema rejects unsupported inferred fields, unknown/private fields, missing KPI and invalid source/basis',()=>{
 const month=reference.months[0];
 const invalid=[
  {...reference,source:{...reference.source,url:'https://evil.example/open?id=x'}},
  {...reference,source:{...reference.source,url:'https://drive.google.com/open?id=other'}},
  {...reference,source:{...reference.source,observedAt:'2099-01-01T00:00:00Z'}},
  {...reference,source:{...reference.source,sheet:undefined}},
  {...reference,months:[]},
  {...reference,months:Array(25).fill(month)},
  {...reference,months:[month,month]},
  {...reference,months:[{...month,month:'2026-13'}]},
  {...reference,months:[{...month,month:'2026-10'}]},
  {...reference,months:[{...month,entity:'corporate'}]},
  {...reference,months:[{...month,month:'2026-05',entity:'individual'}]},
  {...reference,months:[{...month,month:'2026-06',entity:'individual'}]},
  {...reference,months:[{...month,revenue:Infinity}]},
  {...reference,months:[{...month,grossProfit:-Infinity}]},
  {...reference,months:[{...month,revenue:Number.MAX_SAFE_INTEGER+1}]},
  {...reference,months:[{...month,grossProfit:undefined}]},
  {...reference,months:[{...month,operatingIncome:NaN}]},
  ...['netIncome','costOfSales','operatingExpenses','assets','liabilities','equity','bankAccounts','customerEmail'].map(key=>({...reference,months:[{...month,[key]:1}]})),
  {...reference,rawWorkbook:'private'},
 ];
 for(const input of invalid)assert.throws(()=>parseSnapshot({...snapshot,managementKpis:input},'2026-12-17'));
 assert.throws(()=>parseSnapshot({...snapshot,privateAccountNumber:'x'},'2026-12-17'));
 assert.throws(()=>parseSnapshot({...snapshot,managementKpis:undefined},'2026-12-17'));
});

test('reference formula fractions survive parsing and merge exactly while official ledger remains integer-only',()=>{
 const fractional={...reference,months:[{...reference.months[0],grossProfit:33.333333333333336,operatingIncome:-0.125}]};
 const result=parseSnapshot({...snapshot,managementKpis:fractional},'2026-12-17');
 assert.equal(result.managementKpis!.months[0].grossProfit,33.333333333333336);
 const merged=mergeManagementKpis({version:'v',record:{version:'v',snapshot}},fractional,'2026-12-17');
 assert.deepEqual(merged.snapshot.managementKpis,fractional);
 assert.deepEqual(JSON.parse(JSON.stringify(merged.snapshot.managementKpis)),fractional);
 assert.throws(()=>parseSnapshot({...snapshot,ledger:{...snapshot.ledger,months:[{...snapshot.ledger!.months[0],revenue:0.5}]}},'2026-12-17'));
});

test('conditional reference merge preserves current bank, ledger and source; idempotent overlap retains all months',()=>{
 const current={version:'current-version',record:{version:'current-version',snapshot}};
 const first=mergeManagementKpis(current,{...reference,months:reference.months.slice(0,1)},'2026-12-17');
 assert.equal(first.expectedVersion,'current-version');
 assert.deepEqual(first.snapshot.bankAccounts,snapshot.bankAccounts);
 assert.deepEqual(first.snapshot.bankMonthEnds,snapshot.bankMonthEnds);
 assert.deepEqual(first.snapshot.ledger,snapshot.ledger);
 assert.deepEqual(first.snapshot.source,snapshot.source);
 assert.equal(current.record.snapshot.managementKpis,undefined);
 const merged=mergeManagementKpis({...current,record:{...current.record,snapshot:first.snapshot}},reference,'2026-12-17');
 assert.deepEqual(merged.snapshot.managementKpis,reference);
 const idem=mergeManagementKpis({...current,record:{...current.record,snapshot:merged.snapshot}},reference,'2026-12-17');
 assert.deepEqual(idem,merged);
});

test('merge rejects stale/inconsistent view and all source, note or amount conflicts without mutating current',()=>{
 const existing={...snapshot,managementKpis:reference};
 const current={version:'v2',record:{version:'v2',snapshot:existing}};
 const before=JSON.stringify(current);
 assert.throws(()=>mergeManagementKpis({...current,version:'v1'},reference,'2026-12-17'),/INVALID_FINANCE_VIEW/);
 assert.throws(()=>mergeManagementKpis({version:null,record:null},reference,'2026-12-17'),/INVALID_FINANCE_VIEW/);
 assert.throws(()=>mergeManagementKpis(current,{...reference,source:{...reference.source,label:'Changed source'}},'2026-12-17'),/SOURCE_CONFLICT/);
 assert.throws(()=>mergeManagementKpis(current,{...reference,months:[{...reference.months[0],revenue:101}]},'2026-12-17'),/MONTH_CONFLICT/);
 assert.throws(()=>mergeManagementKpis(current,{...reference,months:[{...reference.months[1],note:undefined}]},'2026-12-17'));
 assert.throws(()=>mergeManagementKpis(current,{...reference,months:[{...reference.months[1],note:'Changed basis'}]},'2026-12-17'),/MONTH_CONFLICT/);
 assert.equal(JSON.stringify(current),before);
});
