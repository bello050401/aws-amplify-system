// Read-only hints. A positive result grants no authority; the normal UI claim and
// current candidate/identity guards must still run before any external action.
export const MANUAL_EXCLUDED_ORDERS = new Set([
  'order_2JZwrmehxX3qJiyR5sWzrB', 'order_2JZxAidUcaVdZz5iYoP9LS',
  'order_2Ja6ke7PRKp9LXfAeNFeaq', 'd1237674629', 'k1249413963',
]);
const SIX_HOURS=6*3600000,MAX_AGE=24*3600000;
export function desktopPreflight({jobs,candidates,automaticJobs,now=Date.now()}) {
  const byId=new Map(candidates.map(c=>[c.id,c])),ready=[],excluded=[];
  const allowed=c=>c&&!MANUAL_EXCLUDED_ORDERS.has(c.orderId)&&!['DELETED','ARCHIVED'].includes(c.state)&&!c.deletedAt;
  for(const j of jobs){
    const c=byId.get(j.candidateId);
    if(!allowed(c)||!['WAITING','CLAIMED','WRITE_STARTED'].includes(j.state)){excluded.push(j.id);continue;}
    if(!['IDENTIFY_SALE','VERIFY_SALE','STOCK'].includes(j.purpose))throw Error('PREFLIGHT_RECEIPT_INVALID');
    if(j.purpose==='STOCK'?(c.state!=='DONE'||c.result?.sourceId!==j.inventoryId||(j.stockSnapshot?j.stockSnapshot.quantity!==j.targetQuantity||!j.stockSnapshot.members?.some(m=>m.id===j.inventoryId&&m.quantity===c.result?.remainingQuantity):c.result?.remainingQuantity!==j.targetQuantity)):c.state!=='PENDING'){excluded.push(j.id);continue;}
    if(j.orderId!==c.orderId||(j.orderLineId??'')!==(c.orderLineId??'')){excluded.push(j.id);continue;}
    if((j.leaseUntil??0)>now)continue;
    const created=Date.parse(j.createdAt);
    if(!Number.isFinite(created)||created>now||!Number.isSafeInteger(j.attempts)||j.attempts<1)throw Error('PREFLIGHT_RECEIPT_INVALID');
    // Started writes survive the 24h availability limit, always readback-only.
    if(j.writeStartedAt||j.state==='WRITE_STARTED'){ready.push({id:j.id,kind:'DESKTOP',mode:'RECONCILE_ONLY'});continue;}
    if(now-created>=MAX_AGE)continue;
    const window=Math.max(0,Math.floor((now-created)/SIX_HOURS)),windowStart=created+window*SIX_HOURS;
    const failed=!!j.lastIssue||j.state==='CLAIMED'||j.reason==='DESKTOP_CLAIM_EXPIRED';
    if(failed){
      const last=Date.parse(j.lastIssue?.at??j.updatedAt);
      if(!Number.isFinite(last))throw Error('PREFLIGHT_RECEIPT_INVALID');
      if(last>=windowStart||now<created+SIX_HOURS)continue;
    }
    ready.push({id:j.id,kind:'DESKTOP',mode:'NORMAL_UI',window});
  }
  const cutoff=Date.parse('2026-11-29T07:20:00Z');
  for(const j of automaticJobs){
    const c=byId.get(j.candidateId),at=Date.parse(c?.channel==='YAHOO'?c.yahooAuthenticatedWonAt:c?.receivedAt);
    if(!allowed(c)||c.state!=='PENDING'||c.result||!['BASE','YAHOO'].includes(c.channel)||!['GMAIL','BASE_API'].includes(c.source)||c.source==='GMAIL'&&c.senderAuthenticated!==true||!Number.isFinite(at)||at<cutoff||at>now)continue;
    if(j.state!=='SALE_AUTO_ATTENTION'||j.saleAt||j.bindingRecoveryVersion||!['NOT_UNIQUE','SALE_BINDING_LISTING_CHANGED'].includes(j.reason)||!c.externalListingId)continue;
    ready.push({id:j.id,kind:'BINDING_CHECK',mode:'VERIFY_EXISTING_LINK_ONLY'});
  }
  return {status:ready.length?'READY':'EMPTY',ready,excludedCount:excluded.length};
}
