import {endOf,type Closing,type Line} from './closing';
import {periodTotals,subtotal,type DebtMode} from './debt';
import type {Flash} from './flash';
import type {LedgerMonth} from './model';

export const capitalModes=[['fiscal','当期平均'],['annual','直近12か月平均'],['month','単月']] as const;
export type CapitalMode=DebtMode|'month';
export const capitalNote='売上債権 ＋ 棚卸資産 − 仕入債務。仕入債務には在庫買取未払金を含みます。月商比は営業運転資金を選択期間の月平均売上で割った値です。設立月は1か月と数え、12か月に満たない間は設立以降を使います。';
const seq=(m:string)=>Number(m.slice(0,4))*12+Number(m.slice(5));
function group(lines:Line[],label:string){
 return lines.find(([n])=>n.replace(/[【】\s]/g,'')===label)?.[2];
}
export function capitalSeries(closings:Closing[],selected:string,ledger:LedgerMonth[],mode:CapitalMode,forecast?:Flash){
 const rows=closings.map(c=>{
  const ar=group(c.assets,'流動資産'),ap=group(c.liabilities,'流動負債');
  const raw=ledger.find(m=>m.month===c.month);
  const partial=c.asOf!==endOf(c.month);
  const flash=forecast&&!forecast.final&&forecast.month===c.month&&forecast.asOf>=c.asOf&&!partial&&!c.confirmed&&raw?forecast:undefined;
  const salesDelta=flash?flash.revenue-raw!.revenue:0;
  const stockDelta=flash?raw!.costOfSales-flash.cost:0;
  const receivables=(subtotal(ar??[],/^(売上債権|売掛金|受取手形|電子記録債権)$/)??0)+salesDelta;
  const inventory=(subtotal(ar??[],/^(棚卸資産|たな卸資産|商品|商品及び製品|製品|仕掛品|原材料|貯蔵品|半製品|未着商品)$/)??0)+stockDelta;
  const payable=subtotal(ap??[],/^(仕入債務|買掛金|支払手形|電子記録債務|在庫買取未払金)$/)??0;
  const amount=partial||!ar?.length||!ap?.length?null:receivables+inventory-payable;
  const period=periodTotals(c,ledger,forecast?[forecast]:[],mode==='annual'?'annual':'fiscal',closings);
  const average=partial?null:mode==='month'?(flash?.revenue??raw?.revenue??null):period.average;
  const months=amount!==null&&average!==null&&average>0?amount/average:null;
  const caption=mode==='month'?c.month+(c.confirmed&&!raw?'（単月売上なし）':''):period.caption.replace('・年換算','');
  return {month:c.month,active:c.month===selected,partial,confirmed:c.confirmed?.label,provisional:!!flash,receivables,inventory,payable,amount,average,months,caption};
 }).sort((a,b)=>a.month.localeCompare(b.month));
 return (['amount','months'] as const).map(key=>{
  const money=key==='amount',values=rows.flatMap(r=>r[key]??[]);
  const hi=Math.max(0,...values),lo=Math.min(0,...values);
  const points=rows.map((r,i)=>{
   const v=r[key],text=r.partial?'月途中':v===null?'—':money?(v/10000).toFixed(1)+'万円':v.toFixed(2)+'か月';
   return {...r,text,y:v===null?null:60-48*(v-lo)/(hi-lo||1),consecutive:i>0&&seq(r.month)-seq(rows[i-1].month)===1};
  });
  return {name:money?'営業運転資金':'月商の何か月分か',money,color:money?'#0f766e':'#2458b5',points,point:points.find(p=>p.active)!};
 });
}
