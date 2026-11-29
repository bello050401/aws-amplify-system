import test from 'node:test';
import assert from 'node:assert/strict';
import {desktopInventoryFingerprint,canContinueDesktopInventory} from './desktopInventoryContinuation';
import {newDesktopJob,type DesktopRequest} from './desktopJobModel';
import type {SaleCandidate} from './model';
function fixture(){
 const c={id:'a'.repeat(64),channel:'YAHOO',state:'DONE',orderId:'t1253218326',orderLineId:'',yahooPaymentState:'WAITING',result:{sourceId:'i',soldId:'i',sourceQuantity:1,soldQuantity:1,remainingQuantity:0,quantityDeferred:true,updatedAt:'v1'}} as SaleCandidate;
 const marker={candidateId:c.id,auctionId:c.orderId,state:'WAITING',quantityDeferred:true,sourceQuantity:1,sourceMarket:'',sourceExternalProductId:'',waitingCategoryIds:['reserved','unpaid'],unpaidCategoryId:'unpaid',request:{inventoryId:'i',sourceCandidateId:c.id,quantity:1,market:'ヤフオク',externalProductId:c.orderId}};
 const before={id:'i',sku:'B006042',sourceSystem:'ZAICO',sourceInventoryId:'75591775',quantity:1,market:null,externalProductId:null,categoryIds:marker.waitingCategoryIds,customFields:JSON.stringify({__belloYahooPayment:marker}),updatedAt:'v1'};
 const request:DesktopRequest={purpose:'STOCK',candidateId:c.id,inventoryId:'i',inventoryVersion:'v1',externalId:'mercari-exact',title:'関家具 シードル',imageKeys:['inventory/chair.jpg'],orderId:c.orderId,orderLineId:'',targetQuantity:0,inventoryFingerprint:desktopInventoryFingerprint(before)};
 const job=newDesktopJob(request,Date.now()),item={...before,updatedAt:'v2',updatedBy:'ZAICO暫定同期',market:'ヤフオク',externalProductId:c.orderId,categoryIds:['unpaid']},next={...request,inventoryVersion:'v2',inventoryFingerprint:desktopInventoryFingerprint(item)};
 return {c,marker,before,request,job,item,next};
}
test('exact unpaid full-sale projection preserves original hash and allows idle stock0 continuation',()=>{const f=fixture();const saved=structuredClone(f.job);assert.equal(canContinueDesktopInventory(f.job,f.next,f.c,f.item),true);assert.deepEqual(f.job,saved);const rebased={...f.job,...f.next};const {desktopSnapshot}=require('./desktopJobModel');rebased.snapshot=desktopSnapshot(rebased);assert.equal(canContinueDesktopInventory(rebased,{...f.next,inventoryVersion:'v3'},f.c,{...f.item,updatedAt:'v3'}),true);});
test('pending projection never accepts changed stock identity, reservation, category, order or operator edit',()=>{
 const f=fixture();for(const change of [{quantity:2},{sku:'other'},{sourceInventoryId:'other'},{market:'ベイス'},{externalProductId:'other'},{categoryIds:['selling']},{categoryIds:['unpaid','selling']},{updatedBy:'operator'},{saleEndDate:'2026-11-29'},{outboundBatchId:'out'},{deletedAt:'now'}]){const item={...f.item,...change};assert.equal(canContinueDesktopInventory(f.job,{...f.next,inventoryFingerprint:desktopInventoryFingerprint(item)},f.c,item),false,JSON.stringify(change));}
 for(const change of [{sourceMarket:'wrong'},{sourceQuantity:2},{candidateId:'other'},{auctionId:'other'},{waitingCategoryIds:['unpaid']},{unpaidCategoryId:'other'}]){const item={...f.item,customFields:JSON.stringify({__belloYahooPayment:{...f.marker,...change}})};assert.equal(canContinueDesktopInventory(f.job,{...f.next,inventoryFingerprint:desktopInventoryFingerprint(item)},f.c,item),false);}
 for(const change of [{state:'CLAIMED'},{state:'ATTENTION'},{state:'WRITE_STARTED',writeStartedAt:'now'},{inventoryFingerprint:undefined},{targetQuantity:1}])assert.equal(canContinueDesktopInventory({...f.job,...change} as typeof f.job,f.next,f.c,f.item),false);
 for(const change of [{imageKeys:['other.jpg']},{externalId:'other'},{orderId:'other'},{targetQuantity:1}])assert.equal(canContinueDesktopInventory(f.job,{...f.next,...change},f.c,f.item),false);
});
