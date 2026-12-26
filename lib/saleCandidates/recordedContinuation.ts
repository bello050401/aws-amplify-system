import {CHANNELS,type SaleCandidate} from './model';
import {inventoryCategoryIds} from '../inventory/categories';
import {parseCustomFields} from '../inventory/customFieldsCodecCore';
type Row=Record<string,unknown>;
export const recordedActor='BELLO_RECORDED_EC_ONLY';
export function recentRecorded(c:SaleCandidate,enabledAt:string,now:number){
 const at=Date.parse(c.receivedAt);
 return c.state==='PENDING'&&!c.result&&c.channel!=='DIRECT'&&!!c.orderId&&
 (c.source==='GMAIL'&&c.senderAuthenticated===true||c.source==='BASE_API'&&c.channel==='BASE')&&
 at>=Date.parse(enabledAt)&&at<=now&&now-at<=7*86400000&&c.orderLineCount===1&&
 (c.channel!=='MERCARI'||c.orderTotal===null||c.orderTotal===(c.unitPrice??0)*(c.quantity??0)+(c.shipping??0))&&c.baseDispatchStatus!=='cancelled'&&c.quantity!=null&&Number.isSafeInteger(c.quantity)&&c.quantity>0&&
 c.unitPrice!=null&&Number.isSafeInteger(c.unitPrice)&&c.unitPrice>0&&
 (c.channel!=='YAHOO'||c.identifierType==='AUCTION'&&!!c.yahooAuthenticatedWonAt)&&
 !c.warnings.some(w=>/キャンセル|返品|取消|異なる/.test(w));
}
export function recoverHeld(c:SaleCandidate,job:{state?:string;phase?:string;reason?:string;saleAt?:string;recordedRecoveryVersion?:number},enabledAt:string,now:number){
 return job.state==='SALE_AUTO_ATTENTION'&&job.phase==='REVIEW'&&(!job.recordedRecoveryVersion||job.recordedRecoveryVersion===1&&c.source==="BASE_API"&&c.channel==="BASE"&&Number(c.quantity)>1)&&!job.saleAt&&
  job.reason===(c.channel==='MERCARI'?'MERCARI_ORDER_ALREADY_RECORDED':'CHANNEL_ORDER_ALREADY_RECORDED')&&recentRecorded(c,enabledAt,now);
}
export function recordedPair(c:SaleCandidate,sold:Row,source:Row,masters:readonly {id:string;name:string}[]){
 const q=c.quantity,unit=c.unitPrice;
 if(!q||!unit||!Number.isSafeInteger(q*unit)||sold.salePrice!==q*unit||
 sold.externalProductId!==c.orderId||sold.market!==CHANNELS[c.channel].market||
 typeof sold.saleEndDate!=='string'||!/^\d{4}-\d\d-\d\d$/.test(sold.saleEndDate)||
 !(Math.abs(Date.parse(sold.saleEndDate)-Date.parse(c.saleDate))<=86400000))return;
 for(const row of [sold,source])if(!row.id||typeof row.id!=='string'||typeof row.updatedAt!=='string'||row.deletedAt||row.isDeleted||row.listingPartition==='MERGED')return;
 const ids=inventoryCategoryIds(sold),names=masters.filter(m=>ids.includes(m.id)).map(m=>m.name);
 // Sold-page quantities represent sold units. The terminal category, not a missing count, closes this page.
 if(!names.some(n=>/^(売り切れ|売却済み|発送済み|発送完了|出荷指示済み?|出荷済み|出荷完了)$/.test(n))||
 names.some(n=>/販売中|出品中|出品待ち|入金待ち|未入金|返品|キャンセル/.test(n)))return;
 const data=parseCustomFields(sold.customFields);
 const sale=data?.__belloSale as {sourceInventoryId?:string;physicalQuantity?:number;itemsPerUnit?:number;withoutEconveniListing?:boolean}|undefined;
 const manual=!sale&&source.id!==sold.id&&manualBaseSplit(c,sold,source);
 if(!manual&&(sale?.withoutEconveniListing||data?.__belloYahooPayment&&c.channel!=='YAHOO'||(sale?.sourceInventoryId??sold.id)!==source.id))return;
 const pack=sale?.itemsPerUnit??1,physical=q*pack;
 if(!Number.isSafeInteger(pack)||pack<1||pack>10000||!Number.isSafeInteger(physical)||
 (sale?.physicalQuantity??physical)!==physical|| !manual&&(sold.quantity??1)!==physical)return;
 const remaining=source.id===sold.id?0:source.quantity;
 if(typeof remaining!=='number'||!Number.isSafeInteger(remaining)||remaining<0||source.id!==sold.id&&(!remaining||source.saleEndDate))return;
 return {sourceId:String(source.id),soldId:String(sold.id),soldQuantity:physical,remainingQuantity:remaining,updatedAt:String(source.updatedAt)};
}

function manualBaseSplit(c:SaleCandidate,sold:Row,source:Row){
 const q=c.quantity,remaining=source.quantity;
 if(c.channel!=='BASE'||c.source!=='BASE_API'||!q||q<2||c.orderLineCount!==1||c.warnings.length||
    !(c.baseProductId||c.recordedEc?.baseProductId)||!c.name||typeof remaining!=='number'||remaining<1||
    sold.quantity!=null&&sold.quantity!==q||sold.locationId!==source.locationId||!sold.locationId||
    sold.name!=='【'+q+'脚セット】'+c.name||source.name!=='【在庫'+remaining+'】'+c.name||
    sold.saleEndDate!==c.saleDate||typeof source.purchasePrice!=='number'||source.purchasePrice<=0||
    sold.purchasePrice!==q*source.purchasePrice||c.confirmedLineFee==null||sold.saleCommission!==c.confirmedLineFee||
    c.orderTotal!==sold.salePrice||c.shipping!==0)return false;
 type Entry={at:string;changes:{field:string;before?:{value:number};after?:{value:number}}[]};
 const history=source.editHistory as {entries?:Entry[];cursor?:number}|undefined;
 const entries=history?.entries;
 if(!Array.isArray(entries)||entries.length!==history?.cursor)return false;
 const changes=entries.filter(e=>e.changes.some(x=>x.field==='quantity'));
 const last=changes[changes.length-1];
 const delta=Date.parse(last?.at)-Date.parse(c.receivedAt);
 return delta>=0&&delta<=30*60000&&last.changes.some(x=>x.field==='quantity'&&x.before?.value===remaining+q&&x.after?.value===remaining);
}
