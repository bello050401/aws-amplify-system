import {createHash} from 'node:crypto';
import {DESKTOP_RETRY_MS,DESKTOP_MAX_ATTEMPTS,desktopJobId,desktopSnapshot,type DesktopJob} from './desktopJobModel';
import {MANUAL_EXCLUDED_ORDERS,desktopPreflight} from './desktopPreflight.mjs';
import type {SaleCandidate} from './model';

/** Transport hints only. No title, mail, URL, customer fields or mutation authority. */
export type DesktopWake={jobId:string;candidateId:string;snapshot:string;windowStart:number;windowEnd:number;wakeKey:string};

const hex=(s:unknown)=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const keys=['candidateId','jobId','snapshot','wakeKey','windowEnd','windowStart'];
export function parseDesktopWake(value:unknown):DesktopWake {
 const e=value as DesktopWake;
 if(!e||typeof e!=='object'||Object.keys(e).sort().join()!==keys.join()||![e.jobId,e.candidateId,e.snapshot,e.wakeKey].every(hex)||!Number.isSafeInteger(e.windowStart)||!Number.isSafeInteger(e.windowEnd)||e.windowStart<0||e.windowEnd<=e.windowStart)throw Error('DESKTOP_WAKE_INVALID');
 return e;
}
/** Does not age a receipt, clear a lease, or extend an availability deadline. */
export function receiptWake(j:DesktopJob,now:number):DesktopWake|null {
 if(!['WAITING','CLAIMED','WRITE_STARTED'].includes(j.state)||!['IDENTIFY_SALE','VERIFY_SALE','STOCK'].includes(j.purpose)||MANUAL_EXCLUDED_ORDERS.has(j.orderId))return null;
 if(!hex(j.id)||!hex(j.candidateId)||j.id!==desktopJobId(j)||j.snapshot!==desktopSnapshot(j))return null;
 const created=Date.parse(j.createdAt),write=Date.parse(j.writeStartedAt??'');
 if(!Number.isFinite(created)||created>now||!Number.isSafeInteger(j.attempts)||j.attempts<1)return null;
 const reconcile=!!j.writeStartedAt||j.state==='WRITE_STARTED';
 if(reconcile&&!Number.isFinite(write))return null;
 if(!reconcile&&(now-created>=DESKTOP_MAX_ATTEMPTS*DESKTOP_RETRY_MS||j.attempts>DESKTOP_MAX_ATTEMPTS))return null;
 const windowStart=reconcile?write:created+Math.floor((now-created)/DESKTOP_RETRY_MS)*DESKTOP_RETRY_MS;
 const windowEnd=reconcile?Number.MAX_SAFE_INTEGER:windowStart+DESKTOP_RETRY_MS;
 if(!reconcile&&(j.lastIssue||j.state==='CLAIMED'||j.reason==='DESKTOP_CLAIM_EXPIRED')){
  const last=Date.parse(j.lastIssue?.at??j.updatedAt);
  if(!Number.isFinite(last)||last>=windowStart||now<created+DESKTOP_RETRY_MS)return null;
 }
 const wakeKey=createHash('sha256').update(JSON.stringify(['BELLO_DESKTOP_WAKE_V1',j.id,j.candidateId,j.snapshot,windowStart,windowEnd,j.writeStartedAt??null,j.lastIssue??null])).digest('hex');
 return {jobId:j.id,candidateId:j.candidateId,snapshot:j.snapshot,windowStart,windowEnd,wakeKey};
}
export function validateDesktopWake(event:unknown,j:DesktopJob|undefined,c:SaleCandidate|undefined,now:number):{status:'READY';mode:'NORMAL_UI'|'RECONCILE_ONLY'}|{status:'EXCLUDED'|'STALE'}|{status:'DEFER';until:number} {
 const e=parseDesktopWake(event);
 if(!j||!c||j.id!==e.jobId||j.candidateId!==e.candidateId||c.id!==e.candidateId||j.snapshot!==e.snapshot)return {status:'STALE'};
 if(c.deletedAt||MANUAL_EXCLUDED_ORDERS.has(c.orderId)||!['WAITING','CLAIMED','WRITE_STARTED'].includes(j.state)||j.id!==desktopJobId(j)||j.snapshot!==desktopSnapshot(j))return {status:'EXCLUDED'};
 const trustedNotice=c.source==='GMAIL'&&c.senderAuthenticated===true&&['MERCARI','YAHOO'].includes(c.channel)||c.source==='BASE_API'&&c.channel==='BASE';
 if(c.channel==='BASE'&&c.baseDispatchStatus==='cancelled')return {status:'EXCLUDED'};
 if(!trustedNotice||j.purpose!=='STOCK'&&c.channel!=='MERCARI')return {status:'EXCLUDED'};
 // A seller-order URL is never a product ID. Identification still needs the normal GUI.
 if(j.purpose==='IDENTIFY_SALE'&&(c.externalListingId||c.result||c.name!==j.title||c.quantity!==j.soldQuantity||c.unitPrice!==j.unitPrice||c.mercariOrderUrl!==j.orderUrl||c.mercariShopId!==j.shopId))return {status:'EXCLUDED'};
 // A cross-channel STOCK receipt targets Mercari, while the candidate listing
 // belongs to the sold BASE/Yahoo channel. The recorded stock result and exact
 // receipt (then normal GUI binding) guard that separate target.
 if(j.purpose!=='IDENTIFY_SALE'&&c.channel==='MERCARI'&&c.externalListingId!==j.externalId)return {status:'EXCLUDED'};
 if(j.orderId!==c.orderId||j.orderLineId!==(c.orderLineId??'')||(j.purpose==='STOCK'?c.state!=='DONE':c.state!=='PENDING'))return {status:'EXCLUDED'};
 // Leases can outlive a wake. A single deferred read may run; no claim is stolen.
 if((j.leaseUntil??0)>now)return {status:'DEFER',until:j.leaseUntil!};
 const current=receiptWake(j,now);
 if(!current||keys.some(k=>current[k as keyof DesktopWake]!==e[k as keyof DesktopWake]))return {status:'STALE'};
 const preflight=desktopPreflight({jobs:[j],candidates:[c],automaticJobs:[],now});
 return preflight.ready.length?{status:'READY',mode:j.writeStartedAt||j.state==='WRITE_STARTED'?'RECONCILE_ONLY':'NORMAL_UI'}:{status:'EXCLUDED'};
}
