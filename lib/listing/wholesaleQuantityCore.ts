import type {WholesaleMercariProof} from './wholesaleMercariStock';
export type WholesaleQuantityTarget={productId:string;channel:'BASE'|'MERCARI_SHOPS'|'ECONVENI';ecChannels?:('BASE'|'MERCARI_SHOPS')[];listingId:string;quantity:number;beforeQuantity:number;price:number;state:'QUEUED'|'SENDING'|'DONE'|'ATTENTION';before?:unknown;mercariProof?:WholesaleMercariProof;reason?:string};
export type WholesaleQuantityJob={id:string;inventoryId:string;splitInventoryId:string;inventoryVersion:string;quantity:number;actor:string;targets:WholesaleQuantityTarget[];bindingChecks:unknown[];state:'WHOLESALE_QUANTITY_ACTIVE'|'WHOLESALE_QUANTITY_DONE'|'WHOLESALE_QUANTITY_ATTENTION';revision:number;createdAt:string;receivedAt?:string;updatedAt:string;nextAt:number};
export type WholesaleQuantityPorts={
 validate(job:WholesaleQuantityJob,target:WholesaleQuantityTarget):Promise<void>;
 observe(job:WholesaleQuantityJob,target:WholesaleQuantityTarget):Promise<{done:boolean;safe:boolean;before:unknown}>;
 reserve(job:WholesaleQuantityJob,index:number,before:unknown):Promise<void>;
 send(job:WholesaleQuantityJob,target:WholesaleQuantityTarget):Promise<void>;
 save(job:WholesaleQuantityJob,index:number,state:WholesaleQuantityTarget['state'],reason?:string):Promise<void>;
 finish(job:WholesaleQuantityJob):Promise<void>;
};
/** A committed SENDING receipt authorizes read-only reconciliation forever, never another send. */
export async function runWholesaleQuantityJob(job:WholesaleQuantityJob,p:WholesaleQuantityPorts){
 for(let i=0;i<job.targets.length;i++){
  const target=job.targets[i];if(target.state==='DONE')continue;if(target.state==='ATTENTION')return;
  if(target.state==='SENDING'){
   const after=await p.observe(job,job.targets[i]);await p.save(job,i,after.done?'DONE':'ATTENTION',after.done?undefined:'送信結果が未確認です。数量を再送せず販売先を確認してください。');
   if(!after.done)return;continue;
  }
  await p.validate(job,target);
  const before=await p.observe(job,target);
  if(before.done){await p.save(job,i,'DONE');continue;}
  if(!before.safe){await p.save(job,i,'ATTENTION','販売先の数量・商品情報が変わりました。再確認してください。');return;}
  await p.reserve(job,i,before.before); // same transaction: stock/link/target locks + durable SENDING
  try{await p.send(job,job.targets[i]);}catch{/* The receipt remains: reconcile this exact listing only. */}
  const after=await p.observe(job,job.targets[i]);await p.save(job,i,after.done?'DONE':'ATTENTION',after.done?undefined:'数量変更の結果が未確認です。二重送信を停止しました。');
  if(!after.done)return;
 }
 await p.finish(job);
}
