type Status={state?:string;reason?:string;updatedAt?:string;completedAt?:string};
export function reconcilePostSaleStatusView(jobs:Record<string,Status>,receipts:Array<Status&{candidateId?:string}>,automation:Record<string,Status>){
 const result={...jobs};
 for(const receipt of receipts){
  const id=receipt.candidateId;if(!id||!['REVIEW','ATTENTION'].includes(receipt.state??''))continue;
  const job=jobs[id],auto=automation[id];
  const completed=[job?.state==='SALE_EC_COMPLETE'?job.updatedAt:undefined,auto?.state==='SALE_AUTO_COMPLETE'?auto.completedAt??auto.updatedAt:undefined].filter((v):v is string=>!!v).map(Date.parse).filter(Number.isFinite);
  if(!completed.length||Date.parse(receipt.updatedAt??'')<=Math.max(...completed)||!Number.isFinite(Date.parse(receipt.updatedAt??'')))continue;
  if(job?.state==='SALE_EC_ACTIVE'&&Date.parse(job.updatedAt??'')>=Date.parse(receipt.updatedAt??''))continue;
  result[id]={state:'SALE_EC_ATTENTION',updatedAt:receipt.updatedAt,reason:'売却登録は完了しています。販売先に後から確認が必要な記録があるため、詳細を確認してください。'};
 }
 return result;
}
