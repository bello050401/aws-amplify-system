import {endOf,startOf,type Line,type Closing} from './closing';
import {flashView,type Flash} from './flash';
import type {LedgerMonth} from './model';

export type DebtMode='fiscal'|'annual';
export const debtModes=[['fiscal','当期累計'],['annual','直近12か月']] as const;
const seq=(m:string)=>Number(m.slice(0,4))*12+Number(m.slice(5))-1;
const ym=(i:number)=>Math.floor(i/12)+'-'+String(i%12+1).padStart(2,'0');
export function subtotal(rows:Line[],pattern:RegExp):number|null {
 let total:number|null=null;
 for(const [name,value,children] of rows){
  const n=pattern.test(name.normalize('NFKC').replace(/[【】\s・]/g,''))?value:children?subtotal(children,pattern):null;
  if(n!==null)total=(total??0)+n;
 }
 return total;
}
export function periodTotals(c:Closing,ledger:LedgerMonth[],reports:Flash[],mode:DebtMode,history:Closing[]=[c]){
 const last=seq(c.month);
 const opening=history.find(x=>x.confirmed?.label==='第1期')?.confirmed?.start;
 const floor=mode==='annual'?last-11:seq(startOf(c.month).slice(0,7));
 const first=opening?Math.max(floor,seq(opening.slice(0,7))):floor;
 const fromOpening=opening&&first===seq(opening.slice(0,7));
 const periods=history.filter(x=>x.confirmed&&seq(x.month)<=last&&seq(x.confirmed.start.slice(0,7))>=first);
 const sources:string[]=[];
 const count=last-first+1;
 let revenue=0,missingSales=false,operating=0,dep=0,missingDep=false,provisional=false,used=0;
 for(let i=first;i<=last;i++){
  const m=ym(i),pl=ledger.find(x=>x.month===m),report=reports.find(x=>x.month===m);
  // Only consume whole certified periods. Never prorate one across a rolling boundary.
  const full=periods.find(x=>x.confirmed!.start.slice(0,7)===m);
  if(full){
   const period=full.confirmed!;
   sources.push(period.label+'確定');
   operating+=period.operating;
   if(period.revenue===undefined)missingSales=true;
   else revenue+=period.revenue;
   for(;i<=seq(full.month);i++){
    const d=ledger.find(x=>x.month===ym(i))?.depreciation;
    missingDep ||= d===undefined;
    dep+=d??0;
    used++;
   }
   i--;
   continue;
  }
  if(!pl)continue;
  if(report&&!report.final&&report.asOf>=endOf(m)){
   revenue+=report.revenue;
   operating+=flashView(report).profit;
   provisional=true;
  }else {revenue+=pl.revenue;operating+=pl.revenue-pl.costOfSales-pl.operatingExpenses;}
  if(pl.depreciation===undefined)missingDep=true;
  dep+=pl.depreciation??0;
  used++;
 }
 const caption=(fromOpening?opening:ym(first))+' 〜 '+c.asOf+'（'+
  [used===count?count+'か月'+(count<12||fromOpening&&opening.slice(-2)!=='01'?'・年換算':''):used+'/'+count+'か月',...sources].join('・')+'）';
 return {caption,operating,dep,missingDep,provisional,count,used,average:used===count&&!missingSales&&count>0?revenue/count:null};
}
export function debtAt(c:Closing,ledger:LedgerMonth[],reports:Flash[],mode:DebtMode,history:Closing[]=[c]){
 const {caption,operating,dep,missingDep,provisional,count,used}=periodTotals(c,ledger,reports,mode,history);
 const debt=subtotal(c.liabilities,/^(短期借入金|長期借入金|借入金|役員借入金|1年以内返済予定(の)?長期借入金|一年以内返済予定(の)?長期借入金|社債|1年以内償還予定社債)$/);
 const cash=subtotal(c.assets,/^(現金及び預金|現金および預金|現金預金|現預金|現金|小口現金|普通預金|当座預金|定期預金|預金)$/);
 const partial=c.asOf!==endOf(c.month);
 const annual=used===count&&!partial?(operating+dep)*12/count:null;
 const net=debt===null||cash===null?null:Math.max(0,debt-cash);
 function cell(n:number|null){
  const status=partial?'月途中':annual===null||n===null?'データ不足':annual<=0?'返済原資不足':'';
  const value=annual!==null&&annual>0&&n!==null?n/annual:null;
  return {n,value,status,text:value===null?status:value.toFixed(2)+'年'};
 }
 return {month:c.month,partial,provisional,missingDep,annual,cash,debt,caption,operating,dep,values:[cell(debt),cell(net)]};
}
export function debtSeries(closings:Closing[],selected:string,ledger:LedgerMonth[],reports:Flash[],mode:DebtMode){
 const rows=closings.map(c=>debtAt(c,ledger,reports,mode,closings)).sort((a,b)=>a.month.localeCompare(b.month));
 return ['債務償還年数','実質債務償還年数'].map((name,i)=>{
  const max=Math.max(.01,...rows.map(r=>r.values[i].value??0));
  const points=rows.map((r,j)=>{
   const v=r.values[i];
   return {...r,...v,active:r.month===selected,y:v.value===null?null:60-48*v.value/max,
    consecutive:j>0&&seq(r.month)-seq(rows[j-1].month)===1};
  });
  return {name,color:i?'#2458b5':'#0f766e',formula:i?'借入金から現預金を引いた額':'借入金',points,point:points.find(p=>p.active)!};
 });
}
export const debtNote='返済原資は営業利益と減価償却費の合計。当期は期首から年換算。直近12か月は設立から12か月未満の間、設立月を1か月として年換算します。現預金が借入金以上なら実質年数は0年。';
