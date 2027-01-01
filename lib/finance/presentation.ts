import {forecastBS} from './forecastBS';
import {sum,endOf,type Closing} from './closing';
import type {Flash} from './flash';
import type {ConfirmedFiscalStatement,FinanceSnapshot,LedgerMonth,ManagementKpiMonth} from './model';

export function previousMonth(month:string):string {
 const [year,value]=month.split('-').map(Number);
 return new Date(Date.UTC(year,value-2,1)).toISOString().slice(0,7);
}

export function statementPeriod(month:string,asOf:string) {
 const [year,value]=month.split('-').map(Number);
 const start=`${month}-01`;
 const monthEnd=new Date(Date.UTC(year,value,0)).toISOString().slice(0,10);
 const end=asOf.slice(0,7)===month&&asOf<monthEnd?asOf:monthEnd;
 const partial=end<monthEnd;
 return {start,end,partial,label:`${start}〜${end}${partial?'（途中）':'（月間）'}`,balanceLabel:`${end}${partial?' 時点（途中）':' 月末'}`};
}

export type StatementPeriod=ReturnType<typeof statementPeriod>;

function validMonth(month:string){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||Number(month.slice(0,4))<100)throw Error('INVALID_FINANCE_MONTH');
}

function monthsBetween(start:string,end:string):string[]{
 validMonth(start);validMonth(end);
 const months:string[]=[];
 let current=start;
 while(current<=end){
  months.push(current);
  const [year,value]=current.split('-').map(Number);
  current=new Date(Date.UTC(year,value,1)).toISOString().slice(0,7);
 }
 return months;
}

export function statementMonths(snapshot:FinanceSnapshot):string[]{
 // Include holes so a missing month remains visible and selectable.
 const sources=[...(snapshot.ledger?[snapshot.ledger.asOf.slice(0,7)]:[]),...(snapshot.managementKpis?.months.map(value=>value.month)??[])];
 const end=sources.length?sources.sort().at(-1)!:snapshot.asOf.slice(0,7);
 return monthsBetween('2026-01',end);
}

export function fiscalYearStart(month:string):string {
 validMonth(month);
 const [year,value]=month.split('-').map(Number);
 return `${value>=10?year:year-1}-10`;
}

export function statementMonth(snapshot:FinanceSnapshot,month:string){
 validMonth(month);
 const asOf=snapshot.ledger?.asOf??snapshot.asOf;
 return {
  official:snapshot.ledger?.months.find(value=>value.month===month),
  reference:snapshot.managementKpis?.months.find(value=>value.month===month),
  balanceSheet:snapshot.ledger?.balanceSheets.find(value=>value.month===month),
  period:statementPeriod(month,asOf),
  previousPeriod:statementPeriod(previousMonth(month),asOf),
 };
}

export function cumulativeProfitAndLoss(snapshot:FinanceSnapshot,month:string){
 const startMonth=fiscalYearStart(month);
 const required=monthsBetween(startMonth,month);
 const ledger=new Map(snapshot.ledger?.months.map(value=>[value.month,value]));
 const missingMonths=required.filter(value=>!ledger.has(value));
 const selected=statementMonth(snapshot,month).period;
 const start=`${startMonth}-01`;
 const period:StatementPeriod={...selected,start,label:`${start}〜${selected.end}${selected.partial?'（期中累計・途中）':'（期中累計）'}`};
 let total:LedgerMonth|undefined;
 if(!missingMonths.length){
  total={month,revenue:0,costOfSales:0,operatingExpenses:0,netIncome:0};
  for(const key of ['revenue','costOfSales','operatingExpenses','netIncome'] as const){
   for(const current of required){
    total[key]+=ledger.get(current)![key];
    if(!Number.isSafeInteger(total[key]))throw Error('UNSAFE_FINANCE_TOTAL');
   }
  }
 }
 return {startMonth,endMonth:month,period,missingMonths,complete:missingMonths.length===0,total};
}

export function referenceKpiRows(month:ManagementKpiMonth|undefined):{label:string;value:number|undefined}[]{
 return [{label:'売上',value:month?.revenue},{label:'粗利',value:month?.grossProfit},{label:'営業利益',value:month?.operatingIncome}];
}

export function plRows(month:LedgerMonth|undefined,scope:'monthly'|'fiscal'='monthly'):{label:string;value:number|undefined}[] {
 const gross=month===undefined?undefined:month.revenue-month.costOfSales;
 return [
  {label:'売上',value:month?.revenue},
  {label:'原価',value:month?.costOfSales},
  {label:'粗利',value:gross},
  {label:'販管費',value:month?.operatingExpenses},
  {label:'営業利益',value:month===undefined?undefined:month.revenue-month.costOfSales-month.operatingExpenses},
  {label:scope==='monthly'?'月次純利益':'当期純利益',value:month?.netIncome},
 ];
}

type BankPoint={date:string;balance:number|null;current:boolean};
export function bankSegments(points:readonly BankPoint[]) {
 const segments:{index:number;date:string;balance:number;current:boolean}[][]=[];
 let segment:(typeof segments)[number]=[];
 points.forEach((point,index)=>{
  if(point.balance===null){if(segment.length)segments.push(segment);segment=[];return;}
  segment.push({...point,balance:point.balance,index});
 });
 if(segment.length)segments.push(segment);
 return segments;
}

export function fiscalYears(snapshot:FinanceSnapshot):string[]{
 const months=[...statementMonths(snapshot),...(snapshot.ledger?.months.map(value=>value.month)??[]),...(snapshot.ledger?.balanceSheets.map(value=>value.month)??[])];
 return [...new Set(months.map(month=>fiscalYearStart(month).slice(0,4)))].sort();
}

export function annualStatements(snapshot:FinanceSnapshot,year:string){
 const exact=snapshot.fiscalStatements?.find(period=>period.start===year+'-10-01'&&period.end===(Number(year)+1)+'-09-30');
 if(exact)return confirmedAnnualStatement(exact);
 if(!/^\d{4}$/.test(year))throw Error('INVALID_FINANCE_YEAR');
 const startMonth=year+'-10',endMonth=(Number(year)+1)+'-09';
 validMonth(startMonth);
 const start=startMonth+'-01',end=endMonth+'-30',asOf=snapshot.ledger?.asOf??snapshot.asOf;
 const cutoff=asOf<end?asOf:end,finished=asOf>=end;
 const required=cutoff<start?[]:monthsBetween(startMonth,cutoff.slice(0,7));
 const official=new Map(snapshot.ledger?.months.map(value=>[value.month,value]));
 const missingMonths=required.filter(month=>!official.has(month));
 let total:LedgerMonth|undefined;
 if(required.length&&!missingMonths.length){
  total={month:required.at(-1)!,revenue:0,costOfSales:0,operatingExpenses:0,netIncome:0};
  for(const key of ['revenue','costOfSales','operatingExpenses','netIncome'] as const){
   for(const month of required){total[key]+=official.get(month)![key];if(!Number.isSafeInteger(total[key]))throw Error('UNSAFE_FINANCE_TOTAL');}
  }
 }
 const balanceSheet=snapshot.ledger?.balanceSheets.filter(value=>value.month>=startMonth&&value.month<=cutoff.slice(0,7)&&cutoff>=start).sort((a,b)=>a.month.localeCompare(b.month)).at(-1);
 const balancePeriod=balanceSheet?statementPeriod(balanceSheet.month,asOf):undefined;
 const referenceMonths=snapshot.managementKpis?.months.filter(value=>value.month>=startMonth&&value.month<=endMonth)??[];
 return {year,start,end,cutoff,finished,missingMonths,total,balanceSheet,balancePeriod,referenceMonths,confirmed:undefined as ConfirmedFiscalStatement|undefined,
  label:start+'〜'+end,periodLabel:cutoff<start?'未開始':start+'〜'+cutoff+(finished?'（年度）':'（期中累計・年度未完了）'),
  status:finished?'年度終了':'年度未完了'};
}

function confirmedAnnualStatement(period:ConfirmedFiscalStatement){
 const total:LedgerMonth={month:period.end.slice(0,7),revenue:period.profitAndLoss.revenue,costOfSales:period.profitAndLoss.costOfSales,operatingExpenses:period.profitAndLoss.operatingExpenses,netIncome:period.profitAndLoss.netIncome};
 const balancePeriod:StatementPeriod={start:period.end,end:period.end,partial:false,label:period.end+' 時点（確定決算）',balanceLabel:period.end+' 時点（確定決算）'};
 return {year:fiscalYearStart(period.end.slice(0,7)).slice(0,4),start:period.start,end:period.end,cutoff:period.end,finished:true,missingMonths:[] as string[],total,balanceSheet:{month:period.end.slice(0,7),...period.balanceSheet},balancePeriod,referenceMonths:[] as ManagementKpiMonth[],confirmed:period,label:period.start+'〜'+period.end,periodLabel:period.start+'〜'+period.end+'（確定決算）',status:'確定決算'};
}
export function annualOptions(snapshot:FinanceSnapshot){
 const options=fiscalYears(snapshot).map(year=>({id:year,label:year+'年10月〜'+(Number(year)+1)+'年9月（月次集計）'}));
 for(const period of snapshot.fiscalStatements??[]){
  const exact=options.find(option=>period.start===option.id+'-10-01'&&period.end===(Number(option.id)+1)+'-09-30');
  if(exact)exact.label=period.label+'・確定決算（'+period.start+'〜'+period.end+'）';
  else options.push({id:'statement:'+period.id,label:period.label+'・確定決算（'+period.start+'〜'+period.end+'）'});
 }
 return options;
}
export function annualStatementView(snapshot:FinanceSnapshot,selection:string){
 if(!selection.startsWith('statement:'))return annualStatements(snapshot,selection);
 const period=snapshot.fiscalStatements?.find(period=>period.id===selection.slice('statement:'.length));
 if(!period)throw Error('UNKNOWN_FISCAL_STATEMENT');
 return confirmedAnnualStatement(period);
}
export function confirmedPlRows(period:ConfirmedFiscalStatement){
 const p=period.profitAndLoss;
 return [{label:'売上',value:p.revenue},{label:'原価',value:p.costOfSales},{label:'粗利',value:p.grossProfit},{label:'販管費',value:p.operatingExpenses},{label:'営業利益',value:p.operatingIncome},{label:'営業外損益（純額）',value:p.nonOperatingNet},{label:'経常利益',value:p.ordinaryIncome},{label:'特別損益（純額）',value:p.extraordinaryNet},{label:'税引前当期純利益',value:p.incomeBeforeTax},{label:'法人税等',value:p.incomeTax},{label:'当期純利益',value:p.netIncome}];
}
export type EquityPoint={date:string;equity:number|null;basis:'inferred'|'forecast'|'confirmed'|'observed'|'missing';source:string;note?:string};
export function equityTrend(snapshot:FinanceSnapshot,reports:Flash[]=[],closings:Closing[]=[]):EquityPoint[]{
 const opening=snapshot.equityOpening,periods=snapshot.fiscalStatements??[];
 const start=opening?.date??periods.map(period=>period.start).sort()[0];
 if(!start)return [];
 const cutoff=[start,...(snapshot.ledger?[snapshot.ledger.asOf]:[]),...periods.map(period=>period.end)].filter(date=>date<=snapshot.asOf).sort().at(-1)??start;
 const points:EquityPoint[]=[];
 if(opening)points.push({date:opening.date,equity:opening.equity,basis:opening.basis,source:opening.source.label,note:opening.note});
 for(const period of periods)points.push({date:period.end,equity:period.balanceSheet.equity,basis:'confirmed',source:period.source.label,note:period.label+'・確定決算'});
 for(const bs of snapshot.ledger?.balanceSheets??[]){
  const date=statementPeriod(bs.month,snapshot.ledger!.asOf).end;
  if(date<start)continue;
  const confirmed=points.find(point=>point.date===date&&point.basis==='confirmed');
  if(confirmed){if(confirmed.equity!==bs.equity)throw Error('FISCAL_STATEMENT_BALANCE_CONFLICT');continue;}
  points.push({date,equity:bs.equity,basis:'observed',source:snapshot.ledger!.source});
 }
 for(const month of monthsBetween(start.slice(0,7),cutoff.slice(0,7))){
  const date=statementPeriod(month,cutoff).end;
  if(!points.some(point=>point.date===date&&point.basis!=='inferred'))points.push({date,equity:null,basis:'missing',source:'資料未取得'});
 }
 for(const report of reports){
  const month=report.month;
  const index=points.findIndex(p=>p.date.startsWith(month+'-')&&p.basis==='observed');
  if(index<0||points.some(p=>p.basis==='confirmed'&&p.date.startsWith(month+'-')))continue;
  const base=closings.find(c=>c.month===month&&c.asOf===endOf(month));
  if(report.final){
   if(base)points[index]={date:base.asOf,equity:sum(base.equity),basis:'confirmed',source:'MF 月末BS・経理締め確認済み'};
   else if(points[index].date===endOf(month))points[index]={...points[index],basis:'confirmed'};
   else points[index]={date:endOf(month),equity:null,basis:'missing',source:'確定月末BSの取得待ち'};
   continue;
  }
  const pl=snapshot.ledger?.months.find(m=>m.month===month);
  const result=base&&pl?forecastBS(base,pl,report):null;
  if(result)points[index]={date:result.closing.asOf,equity:sum(result.closing.equity),basis:'forecast',
   source:'自社の速報予測BS（中心値）',note:'純資産の予測範囲 '+result.low.toLocaleString('ja-JP')+'円〜'+result.high.toLocaleString('ja-JP')+'円'};
 }
 return points.sort((a,b)=>a.date.localeCompare(b.date));
}
export const equityBasisLabel={forecast:'速報予測',inferred:'推定（開始残高未確認）',confirmed:'確定資料',observed:'取得済み（月次BS）',missing:'未取得'};
