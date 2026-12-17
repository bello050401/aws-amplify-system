import {parseSnapshot,type FinanceRecord,type ConfirmedFiscalStatement,type EquityOpening,type ManagementKpis} from './model';

type CurrentFinance={version:string|null;record:Pick<FinanceRecord,'version'|'snapshot'>|null};

function sameSource(left:ManagementKpis['source'],right:ManagementKpis['source']){
 return (['label','url','observedAt','sheet'] as const).every(key=>left[key]===right[key]);
}

/** Prepare one conditional import from a fresh GET; this function performs no writes. */
export function mergeManagementKpis(current:CurrentFinance,addendum:ManagementKpis,today?:string){
 if(!current.record||!current.version||current.version!==current.record.version)throw Error('INVALID_FINANCE_VIEW');
 const snapshot=parseSnapshot(current.record.snapshot,today);
 // Validate the addendum independently before merging, including every unknown field.
 const incoming=parseSnapshot({...snapshot,managementKpis:addendum},today).managementKpis!;
 const existing=snapshot.managementKpis;
 if(existing){
  if(!sameSource(existing.source,incoming.source))throw Error('MANAGEMENT_KPI_SOURCE_CONFLICT');
  const months=new Map(existing.months.map(month=>[month.month,month]));
  for(const month of incoming.months){
   const saved=months.get(month.month);
   if(saved&&(['entity','revenue','grossProfit','operatingIncome','note'] as const).some(key=>saved[key]!==month[key]))throw Error('MANAGEMENT_KPI_MONTH_CONFLICT');
   if(!saved)months.set(month.month,month);
  }
  snapshot.managementKpis={source:existing.source,months:[...months.values()].sort((a,b)=>a.month.localeCompare(b.month))};
 }else snapshot.managementKpis=incoming;
 return {expectedVersion:current.version,snapshot:parseSnapshot(snapshot,today)};
}

function canonical(value:unknown):string {
 if(value!==null&&typeof value==='object'&&!Array.isArray(value))return JSON.stringify(Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,v])=>[key,JSON.parse(canonical(v))])));
 return JSON.stringify(value);
}

/** Add source-backed closed periods without replacing monthly books or unrelated evidence. */
export function mergeFiscalEvidence(current:CurrentFinance,statements:ConfirmedFiscalStatement[],opening?:EquityOpening,today?:string){
 if(!current.record||!current.version||current.version!==current.record.version)throw Error('INVALID_FINANCE_VIEW');
 const snapshot=parseSnapshot(current.record.snapshot,today);
 const candidate={...snapshot,fiscalStatements:statements,...(opening?{equityOpening:opening}:{})};
 const incoming=parseSnapshot(candidate,today);
 const periods=new Map(snapshot.fiscalStatements?.map(period=>[period.id,period]));
 for(const period of incoming.fiscalStatements!){
  const saved=periods.get(period.id);
  if(saved&&canonical(saved)!==canonical(period))throw Error('FISCAL_STATEMENT_CONFLICT');
  if(!saved&&[...periods.values()].some(saved=>period.start<=saved.end&&saved.start<=period.end))throw Error('FISCAL_STATEMENT_PERIOD_CONFLICT');
  if(!saved)periods.set(period.id,period);
 }
 if(opening&&snapshot.equityOpening&&canonical(opening)!==canonical(snapshot.equityOpening))throw Error('EQUITY_OPENING_CONFLICT');
 snapshot.fiscalStatements=[...periods.values()].sort((a,b)=>a.start.localeCompare(b.start));
 if(opening)snapshot.equityOpening=opening;
 return {expectedVersion:current.version,snapshot:parseSnapshot(snapshot,today)};
}
