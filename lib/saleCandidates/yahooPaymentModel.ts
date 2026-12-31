import {calculateFee} from './model';
import type {SoldOutRequest} from '../inventory/soldOutInput';
import type {SaleCandidate} from './model';

export type YahooPaymentPlan={candidateId:string;auctionId:string;waiting:boolean;paidAt?:string;amounts?:YahooAmounts};
export const YAHOO_PAYMENT_QUEUE_STATE='YAHOO_PAYMENT_PENDING';
export const yahooPaymentKey=(candidateId:string)=>'YAHOO_PAYMENT:'+candidateId;
export const paymentDate=(at:string)=>new Date(Date.parse(at)+9*3600000).toISOString().slice(0,10);
/** The server obtains this candidate from its own store, never from submitted form data. */
export function yahooPaymentPlan(candidate?:SaleCandidate):YahooPaymentPlan|undefined {
 if(candidate?.channel!=='YAHOO'||candidate.source!=='GMAIL')return undefined;
 if(candidate.identifierType!=='AUCTION'||!(/^[a-z][0-9]{6,15}$/i).test(candidate.orderId))throw Error('YAHOO_PAYMENT_ID_INVALID');
 const at=candidate.yahooPaymentNotice?.receivedAt;
 const paidAt=at&&Number.isFinite(Date.parse(at))?at:undefined;
 const amounts=paidAt?yahooAmounts(candidate):undefined;
 if(paidAt&&candidate.verifiedSaleFacts&&!amounts)throw Error('YAHOO_PAYMENT_AMOUNT_CONFLICT');
 return {candidateId:candidate.id,auctionId:candidate.orderId,waiting:!paidAt,...(paidAt?{paidAt,amounts}:{})};
}

/** Durable validated request used only when the payment worker settles stock. */
export type YahooStockReservation={
 state:'WAITING';quantityDeferred:true;candidateId:string;auctionId:string;sourceQuantity:number;
 sourceMarket:string;sourceExternalProductId:string;beforeCategoryIds:string[];waitingCategoryIds:string[];
 unpaidCategoryId:string;request:SoldOutRequest;
};

export type YahooAmounts={hammer:number;shipping:number|null;gross:number;fee:number};
export function yahooAmounts(c:SaleCandidate):YahooAmounts|undefined{
 if(c.channel!=='YAHOO'||!c.yahooPaymentNotice||!c.verifiedSaleFacts||!c.unitPrice||!c.quantity||
    !Number.isSafeInteger(c.unitPrice)||!Number.isSafeInteger(c.quantity)||c.unitPrice<0||c.quantity<0||
    c.warnings?.some(w=>/異なる/.test(w)))return;
 const hammer=c.unitPrice*c.quantity;
 if(!Number.isSafeInteger(hammer))return;
 const shipping=c.shipping??(c.orderTotal!=null?c.orderTotal-hammer:null);
 const gross=hammer+(shipping??0);
 if(shipping!==null&&(!Number.isSafeInteger(shipping)||shipping<0)||!Number.isSafeInteger(gross)||c.orderTotal!=null&&gross!==c.orderTotal)return;
 return {hammer,shipping,gross,fee:calculateFee('YAHOO',hammer,'')};
}
export function yahooPaidFields(a:YahooAmounts|undefined,price:unknown,commission:unknown,received:unknown){
 if(!a)return;
 if(price!==a.hammer&&price!==a.gross||received!=null&&received!==a.shipping||
    commission!=null&&commission!==0&&commission!==a.fee)throw Error('YAHOO_PAYMENT_AMOUNT_CONFLICT');
 return {salePrice:a.gross,saleCommission:a.fee,
  metadata:{hammerPrice:a.hammer,shippingReceived:a.shipping,shippingPending:a.shipping===null},
  ...(a.shipping===null?{}:{saleShippingCost:String(a.shipping)})};
}
