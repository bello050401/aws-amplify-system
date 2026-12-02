import type {WholesaleSummary} from '../analysis/types';

/** A shared zero baseline and scale keep daily sales/cost bars comparable. */
export function wholesaleBars(points:WholesaleSummary['points'],width=660,height=240) {
  const left=62,right=16,top=18,bottom=34;
  const known=points.flatMap(point=>[point.sales,point.cost]).filter((n):n is number=>n!==null);
  const max=Math.max(1,...known),min=Math.min(0,...known),span=max-min;
  const y=(amount:number)=>top+(max-amount)/span*(height-top-bottom);
  const slot=(width-left-right)/Math.max(1,points.length),barWidth=Math.min(18,slot*.35);
  return {left,right,top,bottom,width,height,min,max,span,y,baseline:y(0),barWidth,
    x:(index:number)=>left+slot*(index+.5),
    bar:(index:number,key:'sales'|'cost')=>{
      const amount=points[index][key];
      if(amount===null)return null;
      return {x:left+slot*(index+.5)+(key==='sales'?-barWidth-1:1),y:Math.min(y(amount),y(0)),width:barWidth,height:Math.abs(y(amount)-y(0)),amount};
    }};
}
