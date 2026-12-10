import type { AnalysisBuild, MonthlyCumulativeSales } from './types';
import { jstDay } from './period';

export function cumulativeSales(build: Pick<AnalysisBuild, 'sales' | 'metadata'>, referenceInstant = build.metadata.asOf): MonthlyCumulativeSales {
  const {coverageStart, coverageEnd} = build.metadata;
  const today = jstDay(referenceInstant);
  const day = Number(today.slice(-2));
  const anchor = new Date(today.slice(0,7)+'-01T00:00:00Z');
  const firstMonth = new Date(Date.UTC(anchor.getUTCFullYear(),anchor.getUTCMonth()-5,1)).toISOString().slice(0,10);
  const daily = new Map<string,number>();
  for (const fact of build.sales) {
    if (!fact.date || fact.date < firstMonth || fact.date > today) continue;
    const amount = (daily.get(fact.date) ?? 0) + (fact.amount ?? 0);
    if (!Number.isSafeInteger(amount)) throw new Error('ANALYSIS_TOTAL_OVERFLOW');
    daily.set(fact.date,amount);
  }
  const months = Array.from({length:6},(_,offset)=>{
    const month = new Date(Date.UTC(anchor.getUTCFullYear(),anchor.getUTCMonth()-offset,1));
    const key = month.toISOString().slice(0,7);
    const length = new Date(Date.UTC(month.getUTCFullYear(),month.getUTCMonth()+1,0)).getUTCDate();
    let total = 0;
    const values = Array.from({length:31},(_,i)=>{
      const date = key+'-'+String(i+1).padStart(2,'0');
      if (i+1>length || key+'-01'<coverageStart || date>coverageEnd || date>today) return null;
      total += daily.get(date) ?? 0;
      if (!Number.isSafeInteger(total)) throw new Error('ANALYSIS_TOTAL_OVERFLOW');
      return total;
    });
    return {label:month.getUTCFullYear()+'年'+(month.getUTCMonth()+1)+'月',values};
  });
  const current = months[0].values[day-1], prior = months[1].values[day-1];
  const difference = current===null || prior===null ? null : current-prior;
  const rate = difference===null || prior===null || prior===0 ? null : difference/prior*100;
  const previous = months.slice(1).map(m=>m.values[day-1]).filter((n):n is number=>n!==null);
  const average = previous.length ? Math.round(previous.reduce((a,b)=>a+b,0)/previous.length) : null;
  return {months,day,current,prior,difference,rate,average};
}
