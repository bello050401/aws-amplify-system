import 'server-only';
import {readYahooRuntimeSession} from '@/lib/listing/yahooAuction/webHttpRuntime';
import {canCancelWithoutBids} from './yahooAuction/webHttpListing';
import type {MarkdownObservation} from './markdown';
import {YahooWorkflowStore,uncertainStage} from './yahooAuction/workflowStore';
import type {TransactWriteCommandInput} from '@aws-sdk/lib-dynamodb';
export type MarkdownReserve=(reserveWith?:(writes:NonNullable<TransactWriteCommandInput['TransactItems']>)=>Promise<void>)=>Promise<void>;
export async function observeMarkdownYahoo(inventoryId:string,listingId:string):Promise<MarkdownObservation>{
 const opened=await readYahooRuntimeSession();if(!opened.ok)throw Error(opened.code);
 const listing=await opened.session.inspectPriceOnlyState(listingId);if(!listing.ok)throw Error(listing.code);
 const p=listing.value;if(!canCancelWithoutBids(p)||p.quantity!==1)throw Error('入札・出品状態・現在価格を確認してください。');
 return {inventoryId,channel:'YAHOO',listingId,price:p.priceYen,title:p.title,quantity:1,active:true,fingerprint:p.sourceFingerprint,checkedAt:new Date().toISOString()};
}
export async function executeMarkdownYahoo(before:MarkdownObservation,newPrice:number,beforeSend:MarkdownReserve,jobId:string):Promise<{status:'succeeded'|'failed'|'unknown';message?:string}>{
 const opened=await readYahooRuntimeSession();if(!opened.ok)return {status:'failed',message:opened.code};
 let reserved=false;const store=new YahooWorkflowStore(before.inventoryId);await store.acquire();
 try{
  const workflow=await store.read();if(workflow&&(uncertainStage(workflow.stage)||workflow.listing&&workflow.listing.auctionId!==before.listingId))return {status:'failed',message:'ヤフオクの別操作または出品番号を確認してください。'};
  const result=await opened.session.updatePriceOnly({auctionId:before.listingId,title:before.title,oldPrice:before.price,newPrice,sourceFingerprint:before.fingerprint,termsAccepted:true},async()=>{await beforeSend(writes=>store.reserveMarkdownPrice({jobId,listingId:before.listingId,oldPrice:before.price,newPrice,sourceFingerprint:before.fingerprint},writes));reserved=true;});
  if(!result.ok&&!reserved&&['WAIT_INTERVAL','BUSY'].includes(result.code))throw Object.assign(Error(result.code),{code:result.code});
  return result.ok?{status:'succeeded'}:{status:reserved?'unknown':'failed',message:result.code};
 }finally{await store.release();}
}
