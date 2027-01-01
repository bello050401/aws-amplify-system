import {sum,endOf,type Closing,type Line} from './closing';

const clean=(name:string)=>name.replace(/[【】\s・]/g,'');
const liquid=new Set(['現金及び預金','現金および預金','現金預金','現預金','現金','小口現金','預金','普通預金','当座預金','定期預金','受取手形','売掛金','有価証券','売買目的有価証券']);
function find(lines:Line[],name:string){return lines.find(row=>clean(row[0])===name);}
function collected(lines:Line[],names:Set<string>):number[]{
 return lines.flatMap(([label,value,children])=>names.has(clean(label))?[value]:children?collected(children,names):[]);
}
export const metrics=[
 {name:'自己資本比率',color:'#0f766e',formula:'自己資本 ÷ 総資産'},
 {name:'流動比率',color:'#2458b5',formula:'流動資産 ÷ 流動負債'},
 {name:'当座比率',color:'#964e12',formula:'当座資産 ÷ 流動負債'}
];
export const explanation='自己資本は純資産から新株予約権・非支配株主持分を除いた額。当座資産はBSの現金及び預金・受取手形・売掛金・有価証券の合計です。在庫は含みません。各比率は百分率で表示し、算出できない場合は「—」とします。';
export function ratios(c:Closing,receivableAdjustment=0){
 const capital=sum(c.equity)-collected(c.equity,new Set(['新株予約権','非支配株主持分'])).reduce((a,b)=>a+b,0);
 const current=find(c.assets,'流動資産'),debt=find(c.liabilities,'流動負債')?.[1];
 const amounts=collected(current?.[2]??[],liquid);
 const quick=amounts.length?amounts.reduce((a,b)=>a+b,receivableAdjustment):undefined;
 return [[capital,sum(c.assets)],[current?.[1],debt],[quick,debt]].map(([n,d])=>({
  n,d,value:n!==undefined&&d!==undefined&&d>0?n*100/d:null
 }));
}
export const percent=(v:number|null)=>v===null?'—':v.toFixed(1)+'%';
const serial=(m:string)=>Number(m.slice(0,4))*12+Number(m.slice(5));
export type RatioForecast = {closing:Closing,receivableAdjustment:number};
export function series(closings:Closing[],selected:string,forecast?:RatioForecast){
 const rows=closings.map(c=>{
  const prediction=forecast?.closing.month===c.month?forecast:undefined;
  const entry=prediction?.closing??c;
  return {...entry,forecast:!!prediction,partial:!prediction&&endOf(entry.month)!==entry.asOf,values:ratios(entry,prediction?.receivableAdjustment??0)};
 }).sort((a,b)=>a.month.localeCompare(b.month));
 return metrics.map((metric,i)=>{
  const values=rows.flatMap(r=>r.values[i].value??[]);
  const lo=Math.min(...values),hi=Math.max(...values);
  const points=rows.map((r,j)=>{
   const cell=r.values[i],v=cell.value;
   const y=v===null?null:hi===lo?36:59-46*(v-lo)/(hi-lo);
   return {...cell,y,month:r.month,confirmed:r.confirmed,forecast:r.forecast,partial:r.partial,active:selected===r.month,
    consecutive:j>0&&serial(r.month)-serial(rows[j-1].month)===1};
  });
  const index=points.findIndex(p=>p.active),point=points[index];
  const previous=point?.consecutive?points[index-1].value:null;
  const diff=point?.value!=null&&previous!=null?Number((point.value-previous).toFixed(1)):null;
  return {...metric,points,point,delta:diff===null?'前月比較なし':'前月比 '+(diff>0?'+':'')+diff.toFixed(1)+'pt'};
 });
}
