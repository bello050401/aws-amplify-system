import type {FinanceSnapshot} from './model';

export type Line = [string,number,Line[]?];
export type Closing = {confirmed?:{label:string,start:string,revenue?:number,operating:number},month:string,asOf:string,assets:Line[],liabilities:Line[],equity:Line[],income:number};
export type Supplement = {checkedAt:string,startedAt:string,warning:string,closings:Closing[]};
export const supplementKey='knowledge/management-finance/mf-statements.json';
function check(ok:unknown):asserts ok {if(!ok)throw Error('INVALID_MF_STATEMENT');}
function money(n:number){check(Number.isSafeInteger(n)&&Math.abs(n)<1e14);return n;}
export function sum(lines:Line[],depth=0):number {
 check(depth<8&&Array.isArray(lines)&&lines.length>0&&lines.length<=150);
 const names=new Set<string>();
 return lines.reduce((a,row)=>{
  check(Array.isArray(row)&&(row.length===2||row.length===3));
  const [name,value,children]=row;
  check(typeof name==='string'&&name.trim()&&name.length<=90&&!names.has(name));
  names.add(name);
  if(row.length===3)check(children&&sum(children,depth+1)===value);
  return money(a+money(value));
 },0);
}
export function endOf(month:string){
 const [y,m]=month.split('-').map(Number);
 return new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
}
export function startOf(month:string){return String(Number(month.slice(0,4))-(month.slice(5)<'10'?1:0))+'-10-01';}
export function validateSupplement(data:Supplement){
 const {startedAt,checkedAt,warning,closings}=data;
 check(Date.parse(checkedAt)-Date.parse(startedAt)>=60000&&Date.parse(checkedAt)<=Date.now()+60000);
 check(typeof warning==='string'&&warning.length<=160&&Array.isArray(closings)&&closings.length<=120);
 const months=new Set<string>();
 for(const c of closings){
  check(/^20\d\d-(0[1-9]|1[0-2])$/.test(c.month)&&!months.has(c.month));
  months.add(c.month);
  check(c.asOf.startsWith(c.month+'-')&&new Date(c.asOf).toISOString().slice(0,10)===c.asOf&&c.asOf<=new Date(Date.parse(checkedAt)+32400000).toISOString().slice(0,10));
  check(sum(c.assets)===sum(c.liabilities)+sum(c.equity));
  money(c.income);
 }
 return data;
}
export function matching(data:Supplement,s:FinanceSnapshot){
 validateSupplement(data);
 return {...data,warning:Date.parse(s.source.observedAt)>Date.parse(data.checkedAt)?'':data.warning,
 closings:data.closings.filter(c=>{
  const b=s.ledger?.balanceSheets.find(x=>x.month===c.month);
  if(!b)return true;
  return b.assets===sum(c.assets)&&b.liabilities===sum(c.liabilities)&&b.equity===sum(c.equity)&&
    (!s.ledger||c.asOf>=s.ledger.asOf||c.asOf===endOf(c.month));
 }).sort((a,b)=>a.month.localeCompare(b.month))};
}
export function blocks(c:Closing){
 return (['assets','liabilities','equity'] as const).map((key,i)=>{
  const rows:{label:string,value:number,depth:number}[]=[];
  function visit(lines:Line[],depth:number){
   for(const [label,value,children] of lines){rows.push({label,value,depth});if(children)visit(children,depth+1);}
  }
  visit(c[key],0);
  if(i===2)rows.push({label:c.income<0?'（うち当期純損失）':'（うち当期純利益）',value:c.income,depth:3});
  return {label:['資産の部','負債の部','純資産の部'][i],rows,total:sum(c[key])};
 });
}

export const archiveKey='knowledge/management-finance/confirmed-bs-v1.json';
export function withConfirmed(data:Supplement,s:FinanceSnapshot,archive:Closing[]):Supplement {
 const merged=new Map(data.closings.map(c=>[c.month,c]));
 for(const c of validateSupplement({...data,closings:archive}).closings){
  const period=s.fiscalStatements?.find(p=>p.end===c.asOf);
  if(!period||period.end!==endOf(c.month))continue;
  const bs=period.balanceSheet,pl=period.profitAndLoss;
  check(sum(c.assets)===bs.assets&&sum(c.liabilities)===bs.liabilities&&sum(c.equity)===bs.equity&&c.income===pl.netIncome);
  merged.set(c.month,{...c,confirmed:{label:period.label,start:period.start,revenue:pl.revenue,operating:pl.operatingIncome}});
 }
 return {...data,closings:[...merged.values()].sort((a,b)=>a.month.localeCompare(b.month))};
}
