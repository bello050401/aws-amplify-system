import { integer } from './normalize';
import { shiftDay } from './period';
import type { AnalysisSource, Fact, Period, WholesaleSummary } from './types';
import {isWholesaleMarket,wholesaleAmounts} from '../wholesaleAmounts';

export function wholesaleFact(row:AnalysisSource):Fact['wholesale'] {
  const market = row.market?.trim() ?? '';
  if (!isWholesaleMarket(market)) return undefined;
  const basis=wholesaleAmounts(row.customFields);
  const amount=(value:unknown,field:unknown):number|null=>{
    const number=integer(value);
    if(number===null)return null;
    if(field==='total')return number;
    const quantity=integer(basis.soldQuantity);
    return field==='unit' && quantity!==null && quantity>0 ? checked(number*quantity) : null;
  };
  const price = amount(row.salePrice,basis.saleBasis);
  // Commission is always the recorded transaction fee, deducted once.
  const fee = row.saleCommission == null ? 0 : integer(row.saleCommission);
  const sales = price === null || fee === null || fee < 0 ? null : checked(price - fee);
  const cost = amount(row.purchasePrice,basis.costBasis);
  return {market,sales,cost};
}

function checked(value:number):number {
  if (!Number.isSafeInteger(value)) throw Error('WHOLESALE_TOTAL_OVERFLOW');
  return value;
}

export function summarizeWholesale(facts:readonly Fact[],period:Period,coverageEnd:string):WholesaleSummary {
  const rows = facts.filter(fact=>fact.wholesale);
  const unknownSales = rows.filter(row=>row.wholesale!.sales===null).length;
  const unknownCost = rows.filter(row=>row.wholesale!.cost===null).length;
  const total = (key:'sales'|'cost') => rows.reduce((sum,row)=>checked(sum+(row.wholesale![key]??0)),0);
  const sales = unknownSales ? null : total('sales');
  const cost = unknownCost ? null : total('cost');
  const markets = ['リステージ','トレファク業者間','バッタヤ','その他の業者'].map(label=>{
    const members = rows.filter(row=>{
      const market=row.wholesale!.market;
      return (market.startsWith('リステージ')?'リステージ':market.startsWith('バッタヤ')?'バッタヤ':market)===label;
    });
    const amount = (key:'sales'|'cost') => members.some(row=>row.wholesale![key]===null) ? null
      : members.reduce((sum,row)=>checked(sum+row.wholesale![key]!),0);
    const sales=amount('sales'),cost=amount('cost');
    return {label,records:members.length,sales,cost,profit:sales===null||cost===null?null:checked(sales-cost),costRate:sales===null||cost===null||sales===0?null:cost/sales*100};
  });
  const byDay = new Map<string,typeof rows>();
  for (const row of rows) {
    if (!row.date) continue;
    const group = byDay.get(row.date) ?? [];
    group.push(row); byDay.set(row.date,group);
  }
  const points:WholesaleSummary['points'] = [];
  const end = period.end < coverageEnd ? period.end : coverageEnd;
  for (let date=period.start;date<=end;date=shiftDay(date,1)) {
    const day = byDay.get(date) ?? [];
    const amount = (key:'sales'|'cost') => day.some(row=>row.wholesale![key]===null) ? null
      : day.reduce((sum,row)=>checked(sum+row.wholesale![key]!),0);
    points.push({date,sales:amount('sales'),cost:amount('cost')});
  }
  return {records:rows.length,sales,cost,profit:sales===null||cost===null ? null : checked(sales-cost),
    costRate:sales===null||cost===null||sales===0 ? null : cost/sales*100,unknownSales,unknownCost,points,markets};
}
