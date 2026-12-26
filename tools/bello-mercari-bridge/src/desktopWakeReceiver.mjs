import {parseDesktopWake,validateDesktopWake,receiptWake} from '../../../lib/saleCandidates/desktopWake.ts';

/** Fixture ports and real IAM transport share this core. No UI/claim/write API
 * is reachable until exact consistent reads and a durable local start record. */
export function createDesktopWakeReceiver({readExact,delivery,dispatch,now=Date.now,defer=(fn,ms)=>setTimeout(fn,ms),onError=()=>{},onResult=()=>{},enabledAt=0,observeOnly=false}){
 const cutoff=typeof enabledAt==='number'?enabledAt:Date.parse(enabledAt);
 if(!Number.isFinite(cutoff)||cutoff<0)throw Error('DESKTOP_WAKE_ACTIVATION_INVALID');
 let tail=Promise.resolve(),closed=false;const timers=new Map();
 async function receive(raw,recover=false){
  let event=parseDesktopWake(raw);
  const run=async()=>{
   if(closed)return {status:'CLOSED'};
   const {job,candidate}=await readExact(event); // adapter MUST use ConsistentRead
   // The old periodic worker was explicitly stopped. A new listener must not
   // silently migrate those older receipts into an automatic execution.
   if(job){
    const creation=[job.createdAt,...(job.availabilityRetries??[]).map(previous=>previous.createdAt)].map(value=>Date.parse(value));
    if(creation.some(value=>!Number.isFinite(value)))return {status:'STALE'};
    if(Math.min(...creation)<cutoff)return {status:'LEGACY_HOLD'};
   }
   // Only locally scheduled recovery can renew a stale hint, never a transport caller.
   if(recover&&job?.id===event.jobId&&job.candidateId===event.candidateId&&job.snapshot===event.snapshot){
    const refreshed=receiptWake(job,now());
    if(refreshed)event=refreshed;
   }
   const decision=validateDesktopWake(event,job,candidate,now());
   if(decision.status==='DEFER'){
    if(!timers.has(event.wakeKey)){
     const timer=defer(()=>{timers.delete(event.wakeKey);receive(event,recover).catch(onError);},Math.min(60000,Math.max(1,decision.until-now())));
     timers.set(event.wakeKey,timer);
    }
    return decision;
   }
   if(decision.status!=='READY')return decision;
   if(observeOnly)return {status:'OBSERVED',mode:decision.mode};
   const prior=delivery.get(event,decision.mode);
   if(prior)return {status:prior.status==='COMPLETE'?'DUPLICATE':'QUARANTINED'};
   const dispatchStarted=now();
   delivery.start(event,{mode:decision.mode,model:'gpt-6.1-terra',effort:'low'});
   const quarantine=async(current)=>{
    delivery.finish(event,'QUARANTINED');
    if(!current){try{current=await readExact(event);}catch{return {status:'QUARANTINED'};}}
    // The durable startWrite receipt authorizes only a new readback hint. This
    // works on a healthy socket as well as after reconnect/process recovery.
    if(decision.mode==='NORMAL_UI'&&current.job?.id===event.jobId&&current.job?.snapshot===event.snapshot&&current.job?.writeStartedAt&&current.job?.state==='WRITE_STARTED'){
     const readback=receiptWake(current.job,now());
     if(readback&&readback.wakeKey!==event.wakeKey)defer(()=>receive(readback).catch(onError),1);
    }
    return {status:'QUARANTINED'};
   };
   // Persisted before launching. A process/connection crash can never be blindly
   // replayed, including under a different availability-window wake key.
   try{
    const result=await dispatch({event,mode:decision.mode,receipt:job,shopId:candidate.channel==='MERCARI'?candidate.mercariShopId:undefined});
    const current=await readExact(event);
    // A worker can exit normally or time out after claiming but before recording
    // evidence. Only a fresh claim with no write intent can use the NEXT window.
    const j=current.job;
    if(!closed&&decision.mode==='NORMAL_UI'&&(result?.ok||result?.reason==='timeout')&&
       j?.state==='CLAIMED'&&j.id===event.jobId&&j.snapshot===event.snapshot&&j.candidateId===event.candidateId&&
       !j.lastIssue&&!j.writeStartedAt&&!j.preWriteEvidence&&j.lease&&j.lease!==job.lease&&
       Date.parse(j.updatedAt)>=dispatchStarted&&Number.isSafeInteger(j.leaseUntil)&&
       j.leaseUntil>dispatchStarted){
     const due=Math.max(j.leaseUntil,now()+60000);
     const next=receiptWake(j,due);
     if(next&&validateDesktopWake(next,j,current.candidate,due).status==='READY'){
      const timer=defer(()=>{timers.delete(next.wakeKey);receive(next,true).catch(onError);},60000);
      timers.set(next.wakeKey,timer);
      delivery.finish(event,'DEFERRED');
      return {status:'DEFERRED'};
     }
    }
    if(result?.ok&&current.job?.id===event.jobId&&current.job?.candidateId===event.candidateId&&current.job?.snapshot===event.snapshot&&!current.job?.writeStartedAt&&current.job?.state!=='COMPLETE'&&Date.parse(current.job?.lastIssue?.at??'')>=dispatchStarted){
     delivery.finish(event,'DEFERRED');return {status:'DEFERRED'};
    }
    if(!result?.ok||current.job?.id!==event.jobId||current.job?.candidateId!==event.candidateId||current.job?.snapshot!==event.snapshot||current.job?.state!=='COMPLETE'){
     return quarantine(current);
    }
    delivery.finish(event,'COMPLETE');return {status:'COMPLETE'};
   }catch{
    return quarantine();
   }
  };
  const next=tail.then(run).then(result=>{onResult({jobId:event.jobId,candidateId:event.candidateId,wakeKey:event.wakeKey,...result});return result;});tail=next.catch(onError);return next;
 }
 return {receive:raw=>receive(raw),async close(){closed=true;for(const t of timers.values())clearTimeout(t);timers.clear();await tail;}};
}

/** Establish subscription first; replay any event racing the bounded catch-up.
 * Only authenticated transport callbacks enter receive. No caller auth flag. */
export async function connectDesktopWake({transport,outbox,receiver,onError=()=>{}}){
 const connection=await transport.subscribe(event=>receiver.receive(event).catch(onError));
 try{
  const page=await outbox.catchup();
  if(page.truncated)throw Error('DESKTOP_WAKE_CATCHUP_LIMIT');
  for(const event of page.events)await receiver.receive(event);
  return connection;
 }catch(error){await connection.close();throw error;}
}
