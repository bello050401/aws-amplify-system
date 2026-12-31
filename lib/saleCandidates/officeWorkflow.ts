import {createHash} from 'node:crypto';
import type {SaleCandidate} from './model';
import type {AutomationJob} from './automationCore';
import type {PostSalePlan} from './postSaleModel';
import {parseCustomFields} from '../inventory/customFieldsCodecCore';

export const SALE_OFFICE_ACTIVE='OFFICE_SALE_ACTIVE';
export const saleOfficeKey=(id:string)=>'OFFICE_SALE:'+id;
export const fingerprint=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
type Row=Record<string,unknown>;
/** Deliberately excludes names, mail, addresses, free text and external URLs. */
export type SaleOfficeFacts={sharedStock?:{inventoryId:string;quantity:number;sku:string}[];assessment?:import('./tradeAssessment').Assessment;trade?:import('./tradeAssessment').TradeContext;ownerRequired?:boolean;sourceListing?:string;available?:number;targets?:import('../office/saleOwner').Target[];candidateId:string;channel:SaleCandidate['channel'];candidateState:SaleCandidate['state'];saleComplete:boolean;waitingPayment:boolean;unresolvedFees?:boolean;sourceId?:string;soldId?:string;soldQuantity?:number;remainingQuantity?:number;saleDate?:string;total?:number|null;commission?:number|null;inventoryVersion?:string;amountEvidence?:{source:"completedSale"|"__belloSale";recordTotal:number;recordCommission:number|null;inventoryTotal:number;inventoryCommission:number|null;orderCommission?:number;matches:boolean};ecState?:PostSalePlan['state'];receipt?:{itemTotal:number;shipping:number;paidTotal:number;quantity:number};zaicoComparison?:{inventoryId:string;localQuantity:number|null;zaicoQuantity:number|null;nameMatches:boolean;categoryMatches:boolean;quantityMatches:boolean}[];zaicoState?:'VERIFIED'|'PENDING'|'REVIEW';issues:string[];pending:string[]};
export type SaleOfficeRecord={id:string;state:typeof SALE_OFFICE_ACTIVE|'OFFICE_SALE_COMPLETE';candidateId:string;receivedAt:string;updatedAt:string;version:string;nextAt:number;pendingSince?:string;guards?:{table:'candidate'|'inventory'|'zaico'|'ec';id:string;field:'updatedAt'|'version';version:string}[];facts:SaleOfficeFacts;factsHash:string};
const gone=(r:Row)=>!!(r.deletedAt||r.isDeleted||r.mergedIntoId||r.mergedIntoInventoryId||r.listingPartition==='MERGED');
export function verifySaleOffice(c:SaleCandidate,job:AutomationJob|undefined,source:Row|undefined,sold:Row|undefined,plan:PostSalePlan|undefined):SaleOfficeFacts{
 const issues:string[]=[],pending:string[]=[];
 const waitingPayment=c.yahooPaymentState==='WAITING'||c.result?.quantityDeferred===true;
 const f:SaleOfficeFacts={candidateId:c.id,channel:c.channel,candidateState:c.state,saleComplete:c.state==='DONE'&&!!c.result,waitingPayment,issues,pending};
 if(job?.officeOwner){
  f.ownerRequired=true;
  if(job.trade)f.trade=job.trade;
  if(job.assessment)f.assessment=job.assessment;
  f.sourceListing=c.externalListingId;
  if(plan){
   f.available=plan.availableQuantity??plan.remaining;
   f.targets=plan.rows.map(r=>({channel:r.channel,listing:r.newListingId??r.externalId,operation:r.operation,quantity:r.targetQuantity,pack:r.unitsPerListing}));
  }
 }
 if(job?.state==='SALE_AUTO_ATTENTION')issues.push('SALE_AUTOMATION_ATTENTION');
 if(!f.saleComplete){if(c.state==='DELETED'||c.state==='ARCHIVED')issues.push('CANDIDATE_UNAVAILABLE');else pending.push('SALE_PENDING');return f;}
 const r=c.result!;
 if(job?.assessment&&job.assessment.pieces!==r.soldQuantity)issues.push('TRADE_PIECES_MISMATCH');
 Object.assign(f,{sourceId:r.sourceId,soldId:r.soldId,soldQuantity:r.soldQuantity,remainingQuantity:r.remainingQuantity});
 if(waitingPayment){pending.push('WAITING_PAYMENT');return f;}
 if(!Number.isSafeInteger(r.soldQuantity)||r.soldQuantity<1||!Number.isSafeInteger(r.remainingQuantity)||r.remainingQuantity<0)issues.push('SALE_QUANTITY_INVALID');
 if(!source||gone(source))issues.push('SOURCE_INVENTORY_UNAVAILABLE');
 if(!sold||gone(sold))issues.push('SOLD_INVENTORY_UNAVAILABLE');
 if(sold&&!gone(sold)){

  if(typeof sold.saleEndDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(sold.saleEndDate)||!Number.isFinite(Date.parse(sold.saleEndDate))||new Date(sold.saleEndDate).toISOString().slice(0,10)!==sold.saleEndDate)issues.push('SALE_DATE_MISSING');
  else f.saleDate=sold.saleEndDate;
  f.inventoryVersion=typeof sold.updatedAt==='string'?sold.updatedAt:undefined;
  const sale=parseCustomFields(sold.customFields)?.__belloSale as {itemsPerUnit?:number;physicalQuantity?:unknown;total?:unknown;commissionTotal?:unknown;sourceInventoryId?:unknown;shippingReceived?:number;yahooReceipt?:{source:string;quantity:number;auctionId:string;itemTotal:number;paidTotal:number}}|undefined;
  const receipt=sale?.yahooReceipt;
  if(receipt&&sale&&c.channel==='YAHOO'&&receipt.source==='YAHOO_TRANSACTION_PAGE'&&receipt.auctionId===c.orderId&&sold.externalProductId===c.orderId&&
    receipt.quantity*(sale.itemsPerUnit??1)===r.soldQuantity&&receipt.quantity===c.quantity&&Number.isSafeInteger(c.unitPrice)&&c.unitPrice!==null&&c.unitPrice>=0&&
    receipt.itemTotal===c.unitPrice*c.quantity&&receipt.itemTotal===sale.total&&receipt.paidTotal===sold.salePrice&&Number.isSafeInteger(sale.shippingReceived)&&
    sale.shippingReceived!>=0&&receipt.paidTotal===receipt.itemTotal+sale.shippingReceived!){
   f.receipt={itemTotal:receipt.itemTotal,shipping:sale.shippingReceived!,paidTotal:receipt.paidTotal,quantity:receipt.quantity};
  }
  if(receipt&&!f.receipt)issues.push('YAHOO_RECEIPT_UNCONFIRMED');
  if((sold.quantity??f.receipt?.quantity)!==r.soldQuantity)issues.push('SOLD_QUANTITY_MISMATCH');
  if(sale&&(sale.physicalQuantity!==r.soldQuantity||sale.sourceInventoryId!==r.sourceId))issues.push('SALE_PROVENANCE_MISMATCH');
  if(c.completedSale){
   const expected=c.completedSale;
   if(expected.quantity!==r.soldQuantity||sold.salePrice!==expected.total||(sold.saleCommission??null)!==(expected.commission??null))issues.push('SALE_AMOUNTS_MISMATCH');
  }else if(sale){if((f.receipt?.paidTotal??sale.total)!==sold.salePrice||(sale.commissionTotal??null)!==(sold.saleCommission??null))issues.push('SALE_AMOUNTS_MISMATCH');}
  else issues.push('SALE_AMOUNTS_UNCONFIRMED');
  f.total=typeof sold.salePrice==='number'&&Number.isSafeInteger(sold.salePrice)?sold.salePrice:null;
  f.commission=typeof sold.saleCommission==='number'&&Number.isSafeInteger(sold.saleCommission)?sold.saleCommission:null;
  const recordTotal=c.completedSale?c.completedSale.total:sale?.total;
  const recordFee=(c.completedSale?c.completedSale.commission:sale?.commissionTotal)??null;
  if(typeof recordTotal==='number'&&Number.isSafeInteger(recordTotal)&&f.total!==null&&(recordFee===null||typeof recordFee==='number'&&Number.isSafeInteger(recordFee))){
   const orderCommission=c.channel==='BASE'&&Number.isSafeInteger(c.confirmedLineFee)?c.confirmedLineFee:undefined;
   const matches=(c.completedSale?recordTotal:f.receipt?.paidTotal??recordTotal)===f.total&&recordFee===f.commission&&(orderCommission===undefined||orderCommission===f.commission);
   f.amountEvidence={source:c.completedSale?'completedSale':'__belloSale',recordTotal,recordCommission:recordFee,inventoryTotal:f.total,inventoryCommission:f.commission,orderCommission,matches};
   if(!matches&&!issues.includes('SALE_AMOUNTS_MISMATCH'))issues.push('SALE_AMOUNTS_MISMATCH');
  }
  if(c.channel==='YAHOO'&&f.commission===null)f.unresolvedFees=true;
  if(f.total===null||f.total<0||f.commission===null&&c.channel!=='YAHOO'||f.commission!==null&&f.commission<0)issues.push('SALE_AMOUNTS_UNCONFIRMED');
 }
 // A later sale may reduce this balance, but requires separate durable provenance.
 // This bounded checkpoint does not have that proof, so a changed remainder stays unresolved.
 if(source&&r.sourceId!==r.soldId&&(!Number.isSafeInteger(source.quantity)||Number(source.quantity)!==r.remainingQuantity))issues.push('REMAINING_QUANTITY_MISMATCH');
 if(!plan||plan.candidateId!==c.id||plan.sourceId!==r.sourceId)pending.push('EC_VERIFICATION_PENDING');
 else{
  f.ecState=plan.state;
  if(plan.state==='ATTENTION'||plan.rows.some(row=>row.state==='BLOCKED'||row.state==='VERIFY_REQUIRED'))issues.push('EC_RESULT_UNCONFIRMED');
  else if(plan.state!=='COMPLETE'||plan.rows.some(row=>row.state!=='DONE'))pending.push('EC_VERIFICATION_PENDING');
 }
 return f;
}

/** Machine PASS requires an explicit schema; prose or a successful device exit is never a verification. */
export function inventoryReview(result:string|undefined):'PASS'|'ISSUE'|'UNCONFIRMED'{
 try{const raw=(result??'').trim().replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,'');const x=JSON.parse(raw);return x&&typeof x.summary==='string'&&x.summary.trim()&&x.summary.length<=2000&&Array.isArray(x.codes)&&x.codes.length<=20&&x.codes.every((c:unknown)=>typeof c==='string'&&/^[A-Z][A-Z0-9_]{0,63}$/.test(c))&&(x.verdict==='ISSUE'||x.verdict==='PASS'&&x.codes.length===0)?x.verdict:'UNCONFIRMED';}catch{return 'UNCONFIRMED';}
}
