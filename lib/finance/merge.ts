import {parseSnapshot,type FinanceRecord,type ManagementKpis} from './model';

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
