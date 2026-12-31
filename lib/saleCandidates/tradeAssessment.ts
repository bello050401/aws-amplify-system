import {yahooPaymentPlan} from './yahooPaymentModel';
import {createHash} from 'node:crypto';
import type {SaleCandidate} from './model';
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export function tradeContext(c:SaleCandidate,item:Record<string,unknown>){
 const details={candidate:c.id,version:c.updatedAt,order:c.orderId,channel:c.channel,listing:c.externalListingId??null,title:c.name,units:c.quantity,price:c.unitPrice,shipping:c.shipping,total:c.orderTotal??null,lines:c.orderLineCount,payment:yahooPaymentPlan(c)?.waiting?'RESERVE':'SALE',warnings:c.warnings,sku:String(item.id),inventoryVersion:String(item.updatedAt),name:String(item.name),stock:Number(item.quantity),cost:item.purchasePrice??null};
 return {...details,key:hash(details)};
}
export type TradeContext=ReturnType<typeof tradeContext>;
export type Assessment={key:string;outcome:'SALE'|'RESERVE'|'INVESTIGATE'|'CONFLICT';sku:string;units:number;pieces:number;subtotal:number;remaining:number;basis:string;risks:string;next:string;channels?:Partial<Record<'BASE'|'YAHOO'|'MERCARI_SHOPS',{listing:string;pack:number}>>;screen?:{order:string;listing:string;units:number;subtotal:number;pieces:number;reference:string}};
export function approvedTrade(t:TradeContext,a?:Assessment){
 if(!a||a.key!==t.key||a.outcome!==t.payment||a.sku!==t.sku||!t.units||!t.price||!t.listing||
 a.units!==t.units||a.subtotal!==t.price*t.units||!Number.isSafeInteger(a.subtotal)||!Number.isSafeInteger(a.pieces)||a.pieces<1||
 a.pieces%a.units!==0||a.pieces>t.stock||a.remaining!==t.stock-a.pieces||
 ![a.basis,a.risks,a.next].every(x=>typeof x==='string'&&x.trim().length>=4&&x.length<=500))return false;
 const pack=a.pieces/a.units;
 const title=t.title.normalize('NFKC');
 const counts=[...title.matchAll(/(\d+)\s*(?:脚|点|台|個|枚)\s*(?:組|セット|一組)/g)].map(m=>Number(m[1]));
 if(counts.some(x=>x!==pack)||/(ペア|\bpair\b)/i.test(title)&&pack!==2)return false;
 if(pack>1&&a.remaining>0&&!a.channels)return false;
 if(a.channels&&Object.entries(a.channels).some(([ch,v])=>!['BASE','MERCARI_SHOPS','YAHOO'].includes(ch)||!v||!Number.isSafeInteger(v.pack)||v.pack<1||v.pack>10000||typeof v.listing!=='string'||!v.listing))return false;
 const complex=pack!==1||Object.keys(a.channels??{}).length>0||/セット|一山|組|ペア|pair|bundle|\bset\b|\d+\s*(脚|台|個|点|枚)|専用|まとめ|取置|同梱/i.test(title);
 if(!complex)return true;
 const s=a.screen;
 return !!s&&t.lines===1&&s.order===t.order&&s.listing===t.listing&&s.units===a.units&&s.subtotal===a.subtotal&&s.pieces===a.pieces&&typeof s.reference==='string'&&s.reference.trim().length>=5&&s.reference.length<=250;
}
