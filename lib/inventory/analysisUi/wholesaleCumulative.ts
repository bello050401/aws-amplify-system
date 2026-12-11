import type {WholesaleSummary} from '../analysis/types';

/** Unknown daily amounts make that series' subsequent cumulative totals unknown. */
export function wholesaleCumulative(points:WholesaleSummary['points'],width=660,height=240) {
  let sales:number|null=0,cost:number|null=0;
  const cumulative=points.map(point=>{
    sales=sales===null||point.sales===null?null:sales+point.sales;
    cost=cost===null||point.cost===null?null:cost+point.cost;
    return {date:point.date,sales,cost};
  });
  const left=62,right=16,top=18,bottom=34;
  const known=cumulative.flatMap(point=>[point.sales,point.cost]).filter((n):n is number=>n!==null);
  const max=Math.max(1,...known),min=Math.min(0,...known),span=max-min;
  const y=(amount:number)=>top+(max-amount)/span*(height-top-bottom);
  const x=(index:number)=>points.length===1?(left+width-right)/2:left+(width-left-right)*index/Math.max(1,points.length-1);
  const path=(key:'sales'|'cost')=>{
    let drawing=false;
    return cumulative.map((point,index)=>{
      const amount=point[key];
      if(amount===null){drawing=false;return '';}
      const command=(drawing?'L':'M')+x(index)+','+y(amount);
      drawing=true;
      return command;
    }).filter(Boolean).join(' ');
  };
  return {cumulative,left,right,top,bottom,width,height,min,max,span,y,x,baseline:y(0),path};
}
