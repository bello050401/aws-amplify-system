import type {AcquisitionDailySummary, PurchaseAuditEntry} from './types';

/** This summary intentionally has no category/lot allocation for daily-only facts. */
export function purchaseDaily(audit:readonly PurchaseAuditEntry[],start:string,end:string):AcquisitionDailySummary {
  const selected=audit.filter(e=>e.date>=start&&e.date<=end);
  const entries=selected.filter(e=>e.status!=='excluded');
  const dates=[...new Set(entries.map(e=>e.date))].sort();
  const points=dates.map(date=>{
    const rows=entries.filter(e=>e.date===date);
    const amounts=rows.map(e=>e.merchandiseAmount), quantities=rows.map(e=>e.merchandiseQuantity);
    const gross=amounts.reduce<number>((s,n)=>s+Math.max(n??0,0),0), returns=amounts.reduce<number>((s,n)=>s-Math.min(n??0,0),0);
    const estimates=rows.filter(e=>e.merchandiseAmount===null&&e.status==='unresolved'&&e.provisionalAmount!==undefined);
    const provisionalAmount=estimates.reduce((s,e)=>s+e.provisionalAmount!,0);
    const combinedAmount=gross-returns+provisionalAmount;
    if(![gross,returns,provisionalAmount,combinedAmount].every(Number.isSafeInteger))throw Error('ANALYSIS_AMOUNT_OVERFLOW');
    return {date,provisionalAmount,combinedAmount,provisionalCount:estimates.length,amount:gross-returns,gross,returns,quantity:quantities.reduce<number>((s,n)=>s+(n??0),0),lots:rows.reduce((s,e)=>s+(e.lots??0),0),records:rows.length,unknownAmount:amounts.filter(n=>n===null).length,unknownQuantity:quantities.filter(n=>n===null).length,unknownLots:rows.filter(e=>e.lots===null).length};
  });
  const total={combinedAmount:0,provisionalAmount:0,provisionalCount:0,amount:0,quantity:0,unknownAmount:0,unknownQuantity:0,records:0};
  for(const p of points)for(const key of Object.keys(total) as (keyof typeof total)[])total[key]+=p[key];
  if(!Object.values(total).every(Number.isSafeInteger))throw Error('ANALYSIS_AMOUNT_OVERFLOW');
  return {points,total,unlocatedRecords:0,audit:selected};
}
