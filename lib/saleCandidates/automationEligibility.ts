import type {SaleCandidate} from './model';

export const isNotificationSale=(c:Pick<SaleCandidate,'source'>)=>c.source==='GMAIL'||c.source==='BASE_API';

/** Also pick up a human-confirmed notification when confirmation happened between worker polls. */
export function shouldSeedAutomation(c:SaleCandidate,enabledAt:string):boolean {
 if(!isNotificationSale(c))return false;
 if(c.state==='PENDING')return true;
 return c.state==='DONE'&&!!c.result&&Number.isFinite(Date.parse(enabledAt))&&
  Number.isFinite(Date.parse(c.completedAt??''))&&Date.parse(c.completedAt!)>=Date.parse(enabledAt);
}

/** Re-enter ordinary validation once after an exact binding becomes available. */
export function canRecoverMissingBinding(c:SaleCandidate,job:{state:string;reason?:string;saleAt?:string;bindingRecoveryVersion?:number},enabledAt:string){
 return c.state==='PENDING'&&!c.result&&isNotificationSale(c)&&job.state==='SALE_AUTO_ATTENTION'&&job.reason==='NOT_UNIQUE'&&!job.saleAt&&!job.bindingRecoveryVersion&&!!c.externalListingId&&Number.isFinite(Date.parse(enabledAt))&&Date.parse(c.channel==='YAHOO'?c.yahooAuthenticatedWonAt??'':c.receivedAt)>=Date.parse(enabledAt);
}

/** Only reclassify an obsolete binding error after an exact existing-sale guard proves a hold. */
export function canReclassifyRecordedSale(c:SaleCandidate,job:{state:string;reason?:string;saleAt?:string;bindingRecoveryVersion?:number},enabledAt:string){
 return job.reason==='SALE_BINDING_LISTING_CHANGED'&&canRecoverMissingBinding(c,{...job,reason:'NOT_UNIQUE'},enabledAt);
}
