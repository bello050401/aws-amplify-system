import 'server-only';
import {readYahooRuntimeSession} from './yahooAuction/webHttpRuntime';
import {canCancelWithoutBids} from './yahooAuction/webHttpListing';
import type {MarkdownObservation} from './markdown';
export async function observeMarkdownYahoo(inventoryId:string,listingId:string):Promise<MarkdownObservation>{
 const opened=await readYahooRuntimeSession();if(!opened.ok)throw Error(opened.code);
 const listing=await opened.session.inspectPriceOnlyState(listingId);if(!listing.ok)throw Error(listing.code);
 const p=listing.value;if(!canCancelWithoutBids(p)||p.quantity!==1)throw Error('入札・出品状態・現在価格を確認してください。');
 return {inventoryId,channel:'YAHOO',listingId,price:p.priceYen,title:p.title,quantity:1,active:true,fingerprint:p.sourceFingerprint,checkedAt:new Date().toISOString()};
}
export async function executeMarkdownYahoo(before:MarkdownObservation,newPrice:number,beforeSend:()=>Promise<void>):Promise<{status:'succeeded'|'failed'|'unknown';message?:string}>{
 const opened=await readYahooRuntimeSession();if(!opened.ok)return {status:'failed',message:opened.code};
 let reserved=false;
 const result=await opened.session.updatePriceOnly({auctionId:before.listingId,title:before.title,oldPrice:before.price,newPrice,sourceFingerprint:before.fingerprint,termsAccepted:true},async()=>{await beforeSend();reserved=true;});
 return result.ok?{status:'succeeded'}:{status:reserved?'unknown':'failed',message:result.code};
}
