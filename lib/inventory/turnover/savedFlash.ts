import {endOf} from '../../finance/closing';
import {flashView,type Flash} from '../../finance/flash';
import type {FlashSummary} from './monthly';

// Same read-only presentation as PL. Never create, interpolate or persist a forecast.
export function flashSummaries(saved:Flash[],current:string):FlashSummary[]{
 return saved.filter(f=>!f.final&&f.month<=current&&f.asOf>=endOf(f.month)).sort((a,b)=>b.month.localeCompare(a.month)).map(f=>{
  const v=flashView(f);
  return {month:f.month,date:endOf(f.month),revenue:f.revenue,gross:f.revenue-f.cost,expenses:v.actual.expenses,profit:v.profit,min:v.min,max:v.max};
 });
}
