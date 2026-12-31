import {nowInJst} from './sales';
import type {SalesTrendPoint} from './salesViewTypes';
import {inventoryTrendLabel} from './salesInventoryTrend';

export type TrendPoint = SalesTrendPoint & {
  average?: {end:number; salesCount:number; inventoryCount:number; ongoing:boolean};
};
export const averageHint='1〜3月・4〜6月・7〜9月・10〜12月の月平均。期間の端と欠測は取得できた月数で計算し、当月は集計時点までを含みます。';

export function quarterAverages(points:SalesTrendPoint[],firstSalesMonth?:string|null,today=nowInJst()):TrendPoint[]{
  const current=today.year*12+today.month;
  const groups=new Map<number,SalesTrendPoint[]>();
  for(const p of points){
    const key=p.year*4+Math.floor((p.month-1)/3);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key)!.push(p);
  }
  return Array.from(groups.values(),rows=>{
    const {year,month}=rows[0];
    const actual=rows.filter(p=>p.year*12+p.month<=current);
    const sales=actual.filter(p=>p.status==='ok'&&(!firstSalesMonth||p.year+'-'+String(p.month).padStart(2,'0')>=firstSalesMonth));
    const inventory=actual.filter(p=>p.inventory?.status==='ok'&&Number.isFinite(p.inventory.total));
    const mean=(values:number[])=>values.length?Math.round(values.reduce((a,b)=>a+b,0)/values.length):0;
    const salesError=actual.some(p=>p.status==='error');
    const inventoryError=actual.some(p=>p.inventory?.status==='error');
    return {year,month,
      average:{end:actual.length?actual[actual.length-1].month:rows[rows.length-1].month,salesCount:sales.length,inventoryCount:inventory.length,ongoing:actual.some(p=>p.year*12+p.month===current)},
      status:salesError?'error':sales.length?'ok':'missing',
      totalSales:mean(sales.map(p=>p.totalSales)),totalGrossProfit:mean(sales.map(p=>p.totalGrossProfit)),
      inventory:inventoryError?{status:'error'}:inventory.length?
        {status:'ok',total:mean(inventory.map(p=>p.inventory!.total!))}:{status:'missing'}};
  });
}

export function periodLabel(p:TrendPoint){
  const a=p.average;
  const range=a&&a.end!==p.month?'〜'+a.end:'';
  return p.year+'年'+p.month+range+'月'+(a?' 月平均'+(p.status==='ok'?'（'+a.salesCount+'か月分）':'')+(a.ongoing?'・当月途中':''):'');
}
export function trendInventoryLabel(p:TrendPoint){
  if(!p.average||p.inventory?.status!=='ok'||p.inventory.total===undefined)return inventoryTrendLabel(p);
  return '平均在庫金額 ¥'+p.inventory.total.toLocaleString('ja-JP')+'（'+p.average.inventoryCount+'か月分）';
}

// Keep every data point interactive even when the axis only has room for a few dates.
export function axisLabel(p:TrendPoint,i:number,count:number,width:number){
  const step=width/Math.max(1,count-1);
  if(!p.average&&step>=22)return p.month===1?String(p.year).slice(-2)+'/1':String(p.month);
  const stride=Math.max(1,Math.ceil(39/step));
  if(i%stride!==0)return '';
  return String(p.year).slice(-2)+'/'+p.month;
}
export function dotSize(count:number,width:number){
  return Math.max(0.8,Math.min(3,width/Math.max(1,count-1)*0.28));
}
