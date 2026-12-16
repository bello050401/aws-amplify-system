import type {LedgerMonth} from './model';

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

export function plRows(month:LedgerMonth|undefined):{label:string;value:number|undefined}[] {
 const gross=month===undefined?undefined:month.revenue-month.costOfSales;
 return [
  {label:'売上',value:month?.revenue},
  {label:'原価',value:month?.costOfSales},
  {label:'粗利',value:gross},
  {label:'販管費',value:month?.operatingExpenses},
  {label:'営業利益',value:month===undefined?undefined:month.revenue-month.costOfSales-month.operatingExpenses},
  {label:'純利益',value:month?.netIncome},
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
