import test from 'node:test';
import assert from 'node:assert/strict';
import {recentRecorded,recoverHeld,recordedPair} from './recordedContinuation';
import type {SaleCandidate} from './model';
const at='2026-12-23T01:00:00Z',now=Date.parse(at);
const c:SaleCandidate={id:'a'.repeat(64),state:'PENDING',channel:'MERCARI',source:'GMAIL',senderAuthenticated:true,name:'stool',quantity:1,unitPrice:19500,orderId:'O',identifierType:'ORDER',saleDate:'2026-12-23',receivedAt:at,createdAt:at,updatedAt:at,shipping:0,orderTotal:19500,payment:'',warnings:[],orderLineCount:1};
const sold={id:'i',market:'メルカリSHOP',externalProductId:'O',salePrice:19500,saleEndDate:'2026-12-22',updatedAt:at,categoryIds:['sold']};
const cats=[{id:'sold',name:'出荷指示済'},{id:'live',name:'販売中'}];
test('terminal sold record with one unit, next day notice, no quantity field',()=>{
 assert.deepEqual(recordedPair(c,sold,sold,cats),{sourceId:'i',soldId:'i',soldQuantity:1,remainingQuantity:0,updatedAt:at});
 for(const change of [{categoryIds:[]},{categoryIds:['sold','live']},{salePrice:200},{externalProductId:'other'},{market:'ヤフオク'},{quantity:2},{saleEndDate:'2026-12-15'},{deletedAt:at}])assert.equal(recordedPair(c,{...sold,...change},sold,cats),undefined);
});
test('split sale takes live source remainder without subtracting twice',()=>{
 const split={...sold,customFields:JSON.stringify({__belloSale:{sourceInventoryId:'root',physicalQuantity:1}})};
 const root={id:'root',quantity:4,updatedAt:at};
 assert.equal(recordedPair(c,split,root,cats)?.remainingQuantity,4);
 for(const quantity of [undefined,null,-1,0,1.2])assert.equal(recordedPair(c,split,{...root,quantity},cats),undefined);
 assert.equal(recordedPair(c,split,{...root,id:'wrong'},cats),undefined);
});
test('guard only authentic single orders, no cancellation or historic replay',()=>{
 assert(recentRecorded(c,at,now));
 for(const change of [{senderAuthenticated:false},{orderLineCount:2},{orderTotal:1},{warnings:['キャンセル']},{quantity:0},{state:'DONE' as const}])assert(!recentRecorded({...c,...change},at,now));
 assert(!recentRecorded(c,at,now+8*86400000));
});
test('held order has one recovery and only in pre-sale review',()=>{
 const j={state:'SALE_AUTO_ATTENTION',phase:'REVIEW',reason:'MERCARI_ORDER_ALREADY_RECORDED'};
 assert(recoverHeld(c,j,at,now));
 for(const patch of [{saleAt:at},{recordedRecoveryVersion:1},{phase:'EC'},{reason:'CANCELLED'},{state:'SALE_AUTO_COMPLETE'}])assert(!recoverHeld(c,{...j,...patch},at,now));
});

test('BASE split verifies ordered total, cost and actual stock movement',()=>{
 const order:SaleCandidate={...c,channel:'BASE',source:'BASE_API',baseProductId:'123',quantity:2,unitPrice:25000,orderTotal:50000,confirmedLineFee:3340};
 const pair={...sold,market:'ベイス',saleEndDate:c.saleDate,name:'【2脚セット】stool',quantity:undefined,locationId:'a',salePrice:50000,purchasePrice:21560,saleCommission:3340};
 const root={id:'root',updatedAt:at,quantity:1,locationId:'a',name:'【在庫1】stool',purchasePrice:10780,editHistory:{cursor:1,entries:[{at,changes:[{field:'quantity',before:{value:3},after:{value:1}}]}]}};
 assert.equal(recordedPair(order,pair,root,cats)?.remainingQuantity,1);
 for(const change of [{salePrice:500000},{purchasePrice:10780},{saleCommission:0},{name:'stool'},{locationId:'b'}])
  assert.equal(recordedPair(order,{...pair,...change},root,cats),undefined);
 for(const change of [{quantity:2},{editHistory:null},{editHistory:{...root.editHistory,cursor:0}}])
  assert.equal(recordedPair(order,pair,{...root,...change},cats),undefined);
});
