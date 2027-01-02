import {categoryFromTitle,TITLE_CATEGORIES,CATEGORY_COLORS} from '../analysis/categoryFromTitle';
import {calculateItemGrossProfit} from '../sales';

export type Sold={name?:string|null,salePrice:number|null,purchasePrice:number|null,category?:string,label?:string};
export type Stock={total:number,estimated?:boolean,asOf?:string};
export type Metric='count'|'sales'|'profit';
export const metrics={count:'販売点数',sales:'売上高',profit:'粗利'};
export const fmt=(n:number)=>n.toLocaleString('ja-JP',{maximumFractionDigits:1});
export const money=(n:number)=>'¥'+fmt(n);
export const period=(v:number|null)=>v===null?'—':v>0&&v<0.01?'0.01未満':v.toFixed(2);
export const pct=(n:number,total:number)=>total>0?(100*n/total).toFixed(1)+'%':'—';
export const monthNumber=(month:string)=>Number(month.slice(0,4))*12+Number(month.slice(5))-1;
export const monthKey=(n:number)=>Math.floor(n/12)+'-'+String(n%12+1).padStart(2,'0');
export const currentKey=()=>new Date(Date.now()+32400000).toISOString().slice(0,7);
export const categories=new Map(TITLE_CATEGORIES.map(c=>[c.id,c.label]));
export type CategoryRow={key:string,label:string,color:string,count:number,sales:number,cost:number,profit:number,missingCost:number,missingSales:number};
export function monthlyReport(month:string,items:Sold[],opening:Stock|null,closing:Stock|null,day:number){
 const rows=new Map<string,CategoryRow>();
 const totals={count:0,sales:0,cost:0,profit:0,missingCost:0,missingSales:0};
 for(const item of items){
  const id=item.category||categoryFromTitle(item.name)||'__unknown__';
  const key=id==='chair' || item.label==='椅子（用途未分類）'?'dining-chair':id;
  const row=rows.get(key)??{key,label:categories.get(key)??item.label??'未分類',color:CATEGORY_COLORS[key]??'#94a3b8',count:0,sales:0,cost:0,profit:0,missingCost:0,missingSales:0};
  for(const v of [row,totals]){
   v.count++;v.sales+=item.salePrice??0;v.cost+=item.purchasePrice??0;
   v.profit+=calculateItemGrossProfit(item.salePrice,item.purchasePrice);
   if(item.purchasePrice==null)v.missingCost++;
   if(item.salePrice==null)v.missingSales++;
  }
  rows.set(key,row);
 }
 const days=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).getUTCDate();
 const average=opening&&closing?(opening.total+closing.total)/2:null;
 const duration=(amount:number)=>average===null||average<=0||amount<=0||day<1?null:average/amount*day/days;
 return {month,days,day,opening,closing,average,totals,rows:[...rows.values()],costMonths:duration(totals.cost),salesMonths:duration(totals.sales)};
}
export type FlashSummary={month:string,date:string,revenue:number,gross:number,expenses:number,profit:number,min:number,max:number};
export type Report=ReturnType<typeof monthlyReport>&{flashes?:FlashSummary[]|null;first:string;current:string;different:boolean;fallback:boolean};
export function distribution(data:Report,metric:Metric){
 const rows=[...data.rows].sort((a,b)=>b[metric]-a[metric]||b.sales-a.sales);
 const positive=rows.reduce((s,r)=>s+Math.max(0,r[metric]),0);
 const negative=rows.some(r=>r[metric]<0);
 return {rows,positive,negative,peak:Math.max(1,...rows.map(r=>Math.abs(r[metric])))};
}
