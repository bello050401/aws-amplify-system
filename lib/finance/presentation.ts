import type {FinanceSnapshot,LedgerMonth,ManagementKpiMonth} from './model';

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
 return {year,start,end,cutoff,finished,missingMonths,total,balanceSheet,balancePeriod,referenceMonths,
  label:start+'〜'+end,periodLabel:cutoff<start?'未開始':start+'〜'+cutoff+(finished?'（年度）':'（期中累計・年度未完了）'),
  status:finished?'年度終了':'年度未完了'};
}
