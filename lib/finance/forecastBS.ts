import {endOf,sum,type Closing,type Line} from './closing';
import {flashView,type Flash} from './flash';
import type {LedgerMonth} from './model';

// Isolated accrual scenario. Keep unallocated movements visible, never mutate MF rows.
export function forecastBS(base:Closing,pl:LedgerMonth,flash:Flash){
 if(flash.final||flash.month!==base.month||pl.month!==base.month||base.asOf!==endOf(base.month)||flash.asOf<base.asOf)return null;
 const v=flashView(flash);
 const sales=flash.revenue-pl.revenue,cost=flash.cost-pl.costOfSales,expenses=v.estimate.expenses-pl.operatingExpenses;
 const delta=sales-cost-expenses;
 function adjust(lines:Line[],name:string,changes:Line[]){
  const index=lines.findIndex(([label])=>label.replace(/[【】\s]/g,'')===name);
  if(index<0||!lines[index][2])return null;
  return lines.map((item,i):Line=>i===index?[item[0],item[1]+sum(changes),[...item[2]!,...changes]]:item);
 }
 const assets=adjust(base.assets,'流動資産',[['速報調整・売上差額（未回収と仮定）',sales],['速報調整・販売原価差額（在庫増減）',-cost]]);
 const liabilities=adjust(base.liabilities,'流動負債',[['速報調整・販管費差額（未払と仮定）',expenses]]);
 const equity=adjust(base.equity,'株主資本',[['速報調整・営業利益差額',delta]]);
 if(!assets||!liabilities||!equity||sum(assets)!==sum(liabilities)+sum(equity))return null;
 const closing:Closing={...base,assets,liabilities,equity,income:base.income+delta};
 return {closing,receivableAdjustment:sales,delta,profit:v.profit,low:sum(equity)+v.min-v.profit,high:sum(equity)+v.max-v.profit};
}
