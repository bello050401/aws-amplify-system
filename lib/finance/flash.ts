export const flashKey='knowledge/management-finance/monthly-flash-v1.json';
export type Amounts={revenue:number,cost:number,expenses:number};
export type Expense=[string,number,number,number,string]; // central, low, high, basis
export type Flash={
 month:string,asOf:string,revenue:number,cost:number,items:Expense[],notes:string[],
 freight:{base:[string,number,number][],posted:number},
 final?:Amounts&{date:string,evidence:string}
};
function requireValid(value:unknown):asserts value {if(!value)throw Error('INVALID_MONTHLY_FLASH');}
const yen=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&Math.abs(v)<1e12;
const label=(v:unknown)=>typeof v==='string'&&v.trim().length>0&&v.length<=400;
const validDay=(s:string)=>/^20\d\d-\d\d-\d\d$/.test(s)&&new Date(s).toISOString().slice(0,10)===s;
export function validateFlash(list:Flash[]){
 requireValid(Array.isArray(list)&&list.length<=120);
 const months=new Set<string>();
 for(const f of list){
  requireValid(validDay(f.asOf)&&/^20\d\d-(0[1-9]|1[0-2])$/.test(f.month)&&f.asOf.slice(0,7)>=f.month&&!months.has(f.month));
  months.add(f.month);
  requireValid(yen(f.revenue)&&f.revenue>=0&&yen(f.cost)&&Array.isArray(f.notes)&&f.notes.every(label)&&Array.isArray(f.items)&&f.items.length>0);
  const names=new Set();
  for(const [name,mid,low,high,basis] of f.items){
   requireValid(label(name)&&!names.has(name)&&label(basis)&&[mid,low,high].every(yen)&&low<=mid&&mid<=high);
   names.add(name);
  }
  const {base,posted}=f.freight;
  requireValid(yen(posted)&&Array.isArray(base)&&base.length>=1&&new Set(base.map(x=>x[0])).size===base.length);
  for(const [month,sales,amount] of base)requireValid(/^20\d\d-(0[1-9]|1[0-2])$/.test(month)&&month<f.month&&yen(sales)&&sales>0&&yen(amount)&&amount>=0&&amount<=sales);
  if(f.final!==undefined){
   const z=f.final;
   requireValid(validDay(z.date)&&z.date.slice(0,7)>f.month&&label(z.evidence)&&[z.revenue,z.cost,z.expenses].every(yen));
  }
 }
 return list;
}
export function flashView(f:Flash){
 const {base,posted}=f.freight;
 const rates=base.map(([,sales,amount])=>amount/sales);
 const [mid,low,high]=[rates.reduce((a,b)=>a+b,0)/rates.length,Math.min(...rates),Math.max(...rates)].map(r=>Math.max(posted,Math.round(r*f.revenue)));
 const delivery:Expense=['荷造運賃の追加分',mid-posted,low-posted,high-posted,
  base.map(([m,s,a])=>m+' '+(100*a/s).toFixed(2)+'%').join('、')+' の売上比を使用。平均で試算し、計上済み '+posted.toLocaleString('ja-JP')+'円を控除。外注倉庫分は別計上。'];
 const items=[...f.items,delivery];
 const total=(i:1|2|3)=>items.reduce((a,b)=>a+b[i],0);
 const estimate={revenue:f.revenue,cost:f.cost,expenses:total(1)};
 const actual=f.final??estimate;
 const gross=f.revenue-f.cost;
 return {items,estimate,actual,freight:[mid,low,high],profit:actual.revenue-actual.cost-actual.expenses,
  projected:gross-estimate.expenses,min:gross-total(3),max:gross-total(2)};
}
