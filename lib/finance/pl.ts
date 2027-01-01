import type {FinanceSnapshot,LedgerMonth} from './model';
import {startOf,endOf} from './closing';
import {flashView,type Flash} from './flash';
import {cumulativeProfitAndLoss,statementPeriod,previousMonth} from './presentation';

export const detailsKey='knowledge/management-finance/pl-detail-v1.json';
const fields=['sales','returns','opening','purchases','discount','closing','other','interest','extra','loss','tax'] as const;
export type Detail={month:string,expenses:Record<string,number>}&Record<typeof fields[number],number>;
export function matches(d:Detail,l:LedgerMonth){
 if(!d||d.month!==l.month||!fields.every(k=>Number.isSafeInteger(d[k]))||!d.expenses||Array.isArray(d.expenses)||typeof d.expenses!=='object')return false;
 const items=Object.entries(d.expenses);
 return items.length<=150&&items.every(([k,v])=>/^[^=+@\-\s][^\r\n]{0,69}$/.test(k)&&Number.isSafeInteger(v))
  &&d.sales-d.returns===l.revenue&&d.opening+d.purchases-d.discount-d.closing===l.costOfSales
  &&items.reduce((a,[,v])=>a+v,0)===l.operatingExpenses
  &&l.revenue-l.costOfSales-l.operatingExpenses+d.other-d.interest+d.extra-d.loss-d.tax===l.netIncome;
}
export function checkedDetails(data:Detail[],ledger:LedgerMonth[]){
 if(!Array.isArray(data)||new Set(data.map(d=>d.month)).size!==data.length)throw Error('Invalid PL');
 return data.filter(d=>ledger.some(l=>matches(d,l)));
}
export type Row={label:string,value:number|null,kind:'section'|'profit'|'detail'|'expense'|'adjust'};
export function buildPL(s:FinanceSnapshot,details:Detail[],month:string,single:boolean,forecast?:Flash){
 const fy=!single?s.fiscalStatements?.find(x=>x.end===endOf(month)):undefined;
 const l=s.ledger?.months.find(x=>x.month===month);
 const total=single?l:cumulativeProfitAndLoss(s,month).total;
 const closed=fy?.profitAndLoss;
 if(!closed&&!total)return null;
 const start=fy?.start??(single?month+'-01':startOf(month));
 const f=forecast&&!closed&&forecast.month===month&&!forecast.final&&forecast.asOf>=endOf(month)&&l?forecast:undefined;
 const v=f&&flashView(f);
 const end=fy?.end??(f?endOf(month):statementPeriod(month,s.ledger!.asOf).end);
 const members=s.ledger?.months.filter(m=>m.month>=start.slice(0,7)&&m.month<=month)??[];
 const parts=checkedDetails(details,members);
 const full=!closed&&members.length>0&&parts.length===members.length;
 const sum=(k:typeof fields[number])=>parts.reduce((n,x)=>n+x[k],0);
 const salesDiff=f?f.revenue-l!.revenue:0,costDiff=f?f.cost-l!.costOfSales:0,expenseDiff=v?v.estimate.expenses-l!.operatingExpenses:0;
 const revenue=closed?.revenue??total!.revenue+salesDiff,cost=closed?.costOfSales??total!.costOfSales+costDiff;
 const gross=revenue-cost,expenses=closed?.operatingExpenses??total!.operatingExpenses+expenseDiff;
 const op=gross-expenses,range=v?[op+v.min-v.profit,op+v.max-v.profit]:null;
 const rows:Row[]=[];
 function add(label:string,value:number|null,kind:Row['kind']='detail'){rows.push({label,value,kind});}
 add('売上高',revenue,'section');
 if(full){add('売上高（値引前）',sum('sales'));add('売上値引・返品',-sum('returns'));}
 if(salesDiff)add('速報調整・売上',salesDiff,'adjust');
 add('売上原価',cost,'section');
 if(full){
  add('期首商品棚卸高',sum('opening'));add('仕入高',sum('purchases'));add('仕入値引・返品',-sum('discount'));
  add('合計',sum('opening')+sum('purchases')-sum('discount'));add('期末商品棚卸高',-sum('closing'));
 }
 if(costDiff)add('速報調整・原価',costDiff,'adjust');
 add('売上総利益',gross,'profit');
 add('販売費及び一般管理費',expenses,'section');
 if(full)for(const label of new Set(parts.flatMap(d=>Object.keys(d.expenses))))add(label,parts.reduce((a,d)=>a+(d.expenses[label]??0),0),'expense');
 if(expenseDiff)add('速報調整・販管費',expenseDiff,'adjust');
 add('営業利益',op,'profit');
 if(full){
  add('営業外収益',sum('other'),'section');add('雑収入',sum('other'));
  add('営業外費用',sum('interest'),'section');add('支払利息',sum('interest'));
 }else if(closed)add('営業外損益（純額）',closed.nonOperatingNet,'section');
 const ordinary=closed?.ordinaryIncome??(full?op+sum('other')-sum('interest'):null);
 add('経常利益',ordinary,'profit');
 if(full){add('特別利益',sum('extra'),'section');add('特別損失',sum('loss'),'section');}
 else if(closed)add('特別損益（純額）',closed.extraordinaryNet,'section');
 add('税引前当期純利益',closed?.incomeBeforeTax??(ordinary===null?null:ordinary+sum('extra')-sum('loss')),'profit');
 add('法人税等',closed?.incomeTax??(full?sum('tax'):null));
 const net=closed?.netIncome??total!.netIncome+salesDiff-costDiff-expenseDiff;
 add('当期純利益',net,'profit');
 return {rows,start,end,full,range,revenue,cost,gross,op,net,expenses,confirmed:fy?.label,flash:!!v,partial:end<endOf(month)};
}
type PL=NonNullable<ReturnType<typeof buildPL>>;
function indicators(p:{revenue:number,cost:number|null,gross:number|null,op:number|null}){
 const rate=(n:number|null)=>n!==null&&p.revenue>0?100*n/p.revenue:null;
 return [
  ['売上高',p.revenue,false],['売上原価率',rate(p.cost),true],
  ['粗利',p.gross,false],['粗利率',rate(p.gross),true],
  ['営業利益',p.op,false],['営業利益率',rate(p.op),true]
 ] as const;
}
export function kpi(p:PL){
 return indicators(p).map(([name,value,rate])=>[name,value===null?'—':rate?value.toFixed(1)+'%':value] as const);
}

export type HistoricalKpi={month:string,revenue:number,cost:number|null,op:number|null};
export const historyKey='knowledge/management-finance/kpi-history-v1.json';
export function checkedHistory(data:HistoricalKpi[]){
 if(!Array.isArray(data)||!data.length||new Set(data.map(x=>x.month)).size!==data.length||
 data.some(x=>!/^202[2-6]-(0[1-9]|1[0-2])$/.test(x.month)||x.month>'2026-09'||!Number.isSafeInteger(x.revenue)||
 [x.cost,x.op].some(v=>v!==null&&!Number.isSafeInteger(v))))throw Error('INVALID_KPI_HISTORY');
 return data.map(({month,revenue,cost,op})=>({month,revenue,cost,op}));
}
export function monthlyKpis(s:FinanceSnapshot,selected:string,forecast?:Flash,history:HistoricalKpi[]=[]){
 const byMonth=new Map<string,{month:string,partial:boolean,flash:boolean,source:string,values:ReturnType<typeof indicators>}>();
 function reference({month,revenue,cost,op}:HistoricalKpi){
  const source=month<'2023'?'販売明細（一部）':month<'2023-07'?'上期収支まとめ':month<'2024'?'売上表':month<'2026'?'収支表':'旧試算表';
  byMonth.set(month,{month,partial:false,flash:false,source,values:indicators({revenue,cost,op,gross:cost===null?null:revenue-cost})});
 }
 history.forEach(reference);
 s.managementKpis?.months.forEach(x=>reference({month:x.month,revenue:x.revenue,cost:Math.round(x.revenue-x.grossProfit),op:x.operatingIncome}));
 for(const {month} of s.ledger?.months??[]){
  const report=s.fiscalStatements?.some(x=>x.end===endOf(month))?undefined:forecast;
  const pl=buildPL(s,[],month,true,report)!;
  byMonth.set(month,{month,partial:pl.partial,flash:pl.flash,source:pl.flash?'速報':'MF帳簿',values:indicators(pl)});
 }
 const rows=[...byMonth.values()].sort((a,b)=>a.month.localeCompare(b.month));
 if(!rows.length)return [];
 return [0,2,4,1,3,5].map(i=>{
  const [name,,rate]=rows[0].values[i];
  const values=rows.flatMap(x=>x.values[i][1]??[]);
  const lo=Math.min(...values),hi=Math.max(...values);
  const y=(n:number)=>hi===lo?36:60-48*(n-lo)/(hi-lo);
  const points=rows.map(({month,flash,partial,values,source},j)=>{
   const value=values[i][1];
   const consecutive=j>0&&rows[j-1].month===previousMonth(month);
   const prev=consecutive?rows[j-1].values[i][1]:null;
   const change=value===null||prev===null||partial||rows[j-1].partial?null:
    rate?Number((value-prev).toFixed(1)):value-prev;
   const label=value===null?'—':rate?value.toFixed(1)+'%':value.toLocaleString('ja-JP')+'円';
   const compact=value===null||rate||Math.abs(value)<10000?label:(value/10000).toFixed(1)+'万';
   const delta=change===null?'':(change>0?'+':'')+change.toLocaleString('ja-JP')+(rate?'pt':'円');
   return {month,source,reference:!flash&&source!=='MF帳簿',value,flash,partial,active:selected===month,consecutive,label,compact,delta,y:value===null?null:y(value)};
  });
  return {name,points,point:points.find(x=>x.active),zero:lo<0&&hi>0?y(0):null};
 });
}
export function priorPL(s:FinanceSnapshot,details:Detail[],month:string){return buildPL(s,details,previousMonth(month),true);}
