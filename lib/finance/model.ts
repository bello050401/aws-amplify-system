export type Source = {label:string;url:string;observedAt:string;syncedAt:string|null};
export type LedgerMonth = {depreciation?:number;month:string;revenue:number;costOfSales:number;operatingExpenses:number;netIncome:number};
export type BalanceSheetMonth = {month:string;assets:number;liabilities:number;equity:number};
export type ManagementKpiMonth = {
 month:string;
 entity:'individual'|'incorporation'|'corporate';
 revenue:number;
 grossProfit:number;
 operatingIncome:number;
 note?:string;
};
// Reference evidence is deliberately separate from the official monthly ledger.
export type ManagementKpis = {
 source:{label:string;url:string;observedAt:string;sheet:string};
 months:ManagementKpiMonth[];
};
export type StatementSource={label:string;documentId:string;observedAt:string;url?:string};
export type ConfirmedFiscalStatement={
 id:string;label:string;start:string;end:string;source:StatementSource;
 profitAndLoss:{revenue:number;costOfSales:number;grossProfit:number;operatingExpenses:number;operatingIncome:number;nonOperatingNet:number;ordinaryIncome:number;extraordinaryNet:number;incomeBeforeTax:number;incomeTax:number;netIncome:number};
 balanceSheet:{assets:number;liabilities:number;equity:number;capital:number};
};
export type EquityOpening={date:string;equity:number;basis:'inferred'|'confirmed';note:string;source:StatementSource};
export type FinanceSnapshot = {schemaVersion:1;asOf:string;source:Source;bankAccounts:{id:string;label:string;balance:number}[];bankMonthEnds:{date:string;balance:number;source:string}[];ledger:null|{asOf:string;source:string;months:LedgerMonth[];balanceSheets:BalanceSheetMonth[]};managementKpis?:ManagementKpis;fiscalStatements?:ConfirmedFiscalStatement[];equityOpening?:EquityOpening};
export type FinanceRecord = {version:string;snapshot:FinanceSnapshot;importedAt:string;importedBy:string};
export type FinanceView = {kpiHistory?:import("./pl").HistoricalKpi[];plDetails?:import("./pl").Detail[];flashes?:import("./flash").Flash[];flashUnavailable?:boolean;supplement?:import('./closing').Supplement;version:string|null;record:FinanceRecord|null};
export function financeAllowed(role:unknown){return role==='ADMIN';}
const fail=()=>{throw new Error('INVALID_SNAPSHOT');};
function text(v:unknown,max=200):asserts v is string {if(typeof v!=='string'||!v.trim()||v.length>max||/[\u0000-\u001f]/.test(v))fail();}
function date(v:unknown):asserts v is string {text(v,10);const d=new Date(v+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==v)fail();}
function amount(v:unknown){if(typeof v!=='number'||!Number.isSafeInteger(v)||Math.abs(v)>1e14)fail();}
// Workbook formula results can contain fractional yen; retain the cached value.
function referenceAmount(v:unknown){if(typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>1e14)fail();}
// Runtime validation deliberately inspects untrusted object fields before casting.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function exact(o:unknown,keys:string[]):asserts o is Record<string,any> {if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).sort().join()!==keys.sort().join())fail();}
function has(o:unknown,key:string){return !!o&&typeof o==='object'&&Object.prototype.hasOwnProperty.call(o,key);}
function timestamp(v:unknown,today:string){text(v,40);if(!/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toLocaleDateString('sv-SE',{timeZone:'Asia/Tokyo'})>today)fail();}
function validateManagementKpis(input:unknown,asOf:string,today:string){
 exact(input,['source','months']);
 exact(input.source,['label','url','observedAt','sheet']);
 text(input.source.label);text(input.source.url,500);text(input.source.sheet);
 const url=new URL(input.source.url);
 if(url.protocol!=='https:'||url.hostname!=='drive.google.com'||url.username||url.password||url.port)fail();
 // This addendum is the known historical workbook, not an arbitrary imported ledger.
 const fileId=url.pathname==='/open'?url.searchParams.get('id'):url.pathname.match(/^\/file\/d\/([^/]+)(?:\/view)?\/?$/)?.[1];
 if(fileId!=='1F8jaFLQubVt7z1R2H-ALJzNf_85iiLmC')fail();
 timestamp(input.source.observedAt,today);
 if(!Array.isArray(input.months)||!input.months.length||input.months.length>24)fail();
 const seen=new Set();
 for(const m of input.months){
  exact(m,['month','entity','revenue','grossProfit','operatingIncome',...(has(m,'note')?['note']:[])]);
  text(m.month,7);
  if(!/^2026-0[1-9]$/.test(m.month)||m.month>asOf.slice(0,7)||seen.has(m.month))fail();
  const entity=m.month<'2026-05'?'individual':m.month==='2026-05'?'incorporation':'corporate';
  if(m.entity!==entity)fail();
  for(const key of ['revenue','grossProfit','operatingIncome'])referenceAmount(m[key]);
  if(has(m,'note'))text(m.note,700);
  seen.add(m.month);
 }
}
function statementSource(input:unknown,today:string){
 exact(input,['label','documentId','observedAt',...(has(input,'url')?['url']:[])]);
 text(input.label);text(input.documentId);timestamp(input.observedAt,today);
 if(has(input,'url')){text(input.url,500);const url=new URL(input.url);if(url.protocol!=='https:'||url.username||url.password)fail();}
}
function validateFiscalEvidence(input:FinanceSnapshot,today:string){
 const periods=input.fiscalStatements;
 if(periods!==undefined){
  if(!Array.isArray(periods)||!periods.length||periods.length>24)fail();
  const ids=new Set<string>();
  for(const period of periods){
   exact(period,['id','label','start','end','source','profitAndLoss','balanceSheet']);
   text(period.id,80);if(!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(period.id)||ids.has(period.id))fail();ids.add(period.id);
   text(period.label);date(period.start);date(period.end);
   if(period.start>period.end||period.end>input.asOf||Date.parse(period.end)-Date.parse(period.start)>366*86400000)fail();
   statementSource(period.source,today);
   const pl=period.profitAndLoss,bs=period.balanceSheet;
   exact(pl,['revenue','costOfSales','grossProfit','operatingExpenses','operatingIncome','nonOperatingNet','ordinaryIncome','extraordinaryNet','incomeBeforeTax','incomeTax','netIncome']);
   exact(bs,['assets','liabilities','equity','capital']);
   Object.values(pl).forEach(amount);Object.values(bs).forEach(amount);
   if(pl.costOfSales<0||pl.operatingExpenses<0||bs.capital<0||pl.revenue-pl.costOfSales!==pl.grossProfit||pl.grossProfit-pl.operatingExpenses!==pl.operatingIncome||pl.operatingIncome+pl.nonOperatingNet!==pl.ordinaryIncome||pl.ordinaryIncome+pl.extraordinaryNet!==pl.incomeBeforeTax||pl.incomeBeforeTax-pl.incomeTax!==pl.netIncome||bs.assets!==bs.liabilities+bs.equity)fail();
   // A confirmed closing statement must never silently override conflicting same-date monthly evidence.
   const monthly=input.ledger?.balanceSheets.find(value=>value.month===period.end.slice(0,7));
   if(monthly){const [y,m]=monthly.month.split('-').map(Number);const end=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10),date=input.ledger!.asOf<end?input.ledger!.asOf:end;if(date===period.end&&(['assets','liabilities','equity'] as const).some(key=>monthly[key]!==bs[key]))throw Error('FISCAL_STATEMENT_BALANCE_CONFLICT');}
  }
  const sorted=periods.slice().sort((a,b)=>a.start.localeCompare(b.start));
  if(sorted.some((value,index)=>index>0&&sorted[index-1].end>=value.start))fail();
 }
 if(input.equityOpening!==undefined){
  const opening=input.equityOpening;exact(opening,['date','equity','basis','note','source']);date(opening.date);amount(opening.equity);text(opening.note,700);
  if(!['inferred','confirmed'].includes(opening.basis)||opening.date>input.asOf||periods?.some(period=>period.start<opening.date))fail();statementSource(opening.source,today);
  if(opening.basis==='confirmed'){
   const closing=periods?.find(period=>period.end===opening.date);
   if(closing&&closing.balanceSheet.equity!==opening.equity)throw Error('EQUITY_OPENING_CONFLICT');
   const monthly=input.ledger?.balanceSheets.find(value=>value.month===opening.date.slice(0,7));
   if(monthly){const [y,m]=monthly.month.split('-').map(Number);const end=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10),date=input.ledger!.asOf<end?input.ledger!.asOf:end;if(date===opening.date&&monthly.equity!==opening.equity)throw Error('EQUITY_OPENING_CONFLICT');}
  }
 }
}
export function parseSnapshot(input:unknown,today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Tokyo'})):FinanceSnapshot {
 exact(input,['schemaVersion','asOf','source','bankAccounts','bankMonthEnds','ledger',...(has(input,'managementKpis')?['managementKpis']:[]),...(has(input,'fiscalStatements')?['fiscalStatements']:[]),...(has(input,'equityOpening')?['equityOpening']:[])]);
 if(input.schemaVersion!==1)fail();date(input.asOf);if(input.asOf>today)fail();
 exact(input.source,['label','url','observedAt','syncedAt']);text(input.source.label);text(input.source.url,500);
 const url=new URL(input.source.url);if(url.protocol!=='https:'||!['accounting.moneyforward.com','biz.moneyforward.com'].includes(url.hostname))fail();
 for(const k of ['observedAt','syncedAt']){const v=input.source[k];if(v===null&&k==='syncedAt')continue;text(v,40);if(!/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toLocaleDateString('sv-SE',{timeZone:'Asia/Tokyo'})>today)fail();}
 if(!Array.isArray(input.bankAccounts)||!input.bankAccounts.length||input.bankAccounts.length>50)fail();
 const ids=new Set();for(const a of input.bankAccounts){exact(a,['id','label','balance']);text(a.id,80);text(a.label);amount(a.balance);if(ids.has(a.id))fail();ids.add(a.id);}
 if(!Array.isArray(input.bankMonthEnds)||input.bankMonthEnds.length>120)fail();const dates=new Set();
 for(const p of input.bankMonthEnds){exact(p,['date','balance','source']);date(p.date);amount(p.balance);text(p.source,700);const d=new Date(p.date+'T00:00:00Z');if(new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).toISOString().slice(0,10)!==p.date||p.date>input.asOf||dates.has(p.date))fail();dates.add(p.date);}
 if(input.ledger!==null){const l=input.ledger;exact(l,['asOf','source','months','balanceSheets']);date(l.asOf);if(l.asOf>input.asOf)fail();text(l.source,700);for(const kind of ['months','balanceSheets']){if(!Array.isArray(l[kind])||l[kind].length>24)fail();const seen=new Set();for(const m of l[kind]){exact(m,kind==='months'?['month','revenue','costOfSales','operatingExpenses','netIncome',...(Object.prototype.hasOwnProperty.call(m??{},'depreciation')?['depreciation']:[])]:['month','assets','liabilities','equity']);text(m.month,7);if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(m.month)||m.month>l.asOf.slice(0,7)||seen.has(m.month))fail();seen.add(m.month);for(const [k,v] of Object.entries(m))if(k!=='month')amount(v);if(kind==='months'&&(m.costOfSales<0||m.operatingExpenses<0||(m.depreciation??0)<0))fail();if(kind==='balanceSheets'&&m.assets!==m.liabilities+m.equity)fail();}}}
 if(has(input,'managementKpis'))validateManagementKpis(input.managementKpis,input.asOf,today);
 if(has(input,'fiscalStatements')&&input.fiscalStatements===undefined||has(input,'equityOpening')&&input.equityOpening===undefined)fail();
 validateFiscalEvidence(input as FinanceSnapshot,today);
 const result=JSON.parse(JSON.stringify(input)) as FinanceSnapshot;amount(bankTotal(result));return result;
}
export function bankTotal(s:FinanceSnapshot){return s.bankAccounts.reduce((n,a)=>n+a.balance,0);}
export function bankTrend(s:FinanceSnapshot){const [year,month]=s.asOf.split('-').map(Number);return Array.from({length:12},(_,i)=>{const end=new Date(Date.UTC(year,month-11+i,0)).toISOString().slice(0,10);return i===11?{date:s.asOf,balance:bankTotal(s),current:true}:{date:end,balance:s.bankMonthEnds.find(p=>p.date===end)?.balance??null,current:false};});}
export function waterfall(m:LedgerMonth){let v=0;return [{label:'売上高',delta:m.revenue},{label:'売上原価',delta:-m.costOfSales},{label:'販管費',delta:-m.operatingExpenses},{label:'営業外・特別損益・税等（差額）',delta:m.netIncome-(m.revenue-m.costOfSales-m.operatingExpenses)}].map(p=>{const start=v;v+=p.delta;return {...p,start,end:v};});}
