import {createHash} from 'node:crypto';
import type {SaleOfficeRecord} from '../saleCandidates/officeWorkflow';

export type Target={channel:string;listing:string;operation:string;quantity?:number;pack?:number};
export type OwnerDecision={taskId:string;candidateId:string;token:string;action:string;at:string;proof?:string;device:string;config:number};
export function ownerToken(row:SaleOfficeRecord){
 const guards=(row.guards??[]).map(g=>[g.table,g.id,g.field,g.version].join(':')).sort();
 return createHash('sha256').update(JSON.stringify([row.candidateId,row.factsHash,guards])).digest('hex');
}
export function validReadback(row:SaleOfficeRecord,proof:string){
 const f=row.facts;
 if(!f.ownerRequired||!f.saleComplete||f.waitingPayment||f.issues.length||f.pending.length||
    f.ecState!=='COMPLETE'||f.zaicoState!=='VERIFIED'||!f.zaicoComparison?.length||
    !f.zaicoComparison.every(x=>x.quantityMatches&&Number.isSafeInteger(x.localQuantity)&&x.localQuantity===x.zaicoQuantity&&x.categoryMatches&&x.nameMatches)||
    !f.soldId||!f.sourceId||![f.sourceId,f.soldId].every(id=>f.zaicoComparison?.some(x=>x.inventoryId===id))||
    !Number.isSafeInteger(f.available)||(f.available??-1)<0||!f.sourceListing||!f.targets||!f.amountEvidence?.matches)return false;
 const sold=f.channel==='MERCARI'?'MERCARI_SHOPS':f.channel;
 const evidence=proof.split(',');
 if(evidence.length!==f.targets.length+1||evidence[0]!==sold+'='+f.sourceListing+'@KEEP')return false;
 const available=f.available!;
 const seen=new Set<string>();
 return f.targets.every((r,i)=>{
  if(!['BASE','MERCARI_SHOPS','YAHOO'].includes(r.channel)||!r.listing||seen.has(r.channel))return false;
  seen.add(r.channel);
  if(r.operation==='STOP'){
   return r.channel!==sold&&f.available===0&&evidence[i+1]===r.channel+'='+r.listing+'@OFF';
  }
  return ['STOCK','RELIST'].includes(r.operation)&&available>0&&Number.isSafeInteger(r.quantity)&&(r.quantity??0)>0&&
   r.quantity===(r.channel==='YAHOO'?1:Math.floor(available/(r.pack??1)))&&evidence[i+1]===r.channel+'='+r.listing+'@'+r.quantity;
 });
}
export function ownerConfirmed(row:SaleOfficeRecord,task:string,decision:OwnerDecision|undefined,device:string|undefined,config:number){
 return !!device&&decision?.action==='CONFIRM'&&decision.config===config&&decision.device===device&&
 decision.taskId===task&&decision.candidateId===row.candidateId&&decision.token===ownerToken(row)&&
 !!decision.proof&&validReadback(row,decision.proof);
}
