import test from 'node:test';
import assert from 'node:assert/strict';
import {parseBaseOrder} from './baseOrders';
import {automaticSaleDecision} from './automationPolicy';
import {DEFAULT_FEES} from './model';
const now='2026-11-29T09:24:00Z',enabled='2026-11-29T00:00:00Z';
function fixture(){return {order:{unique_key:'DDABE4B7C4E9002F',ordered:1795943053,payment:'creditcard',dispatch_status:'ordered',cancelled:null,shipping_fee:0,total:328000,fee_type:'base',order_discount:{discount:0,note:null,is_allocate_user_balance_log:0},order_header_coin:{discount:0,note:null},order_charge:{collected_fee:9840},c_c_payment_transaction:{collected_fee:11848,status:'creditable'},coin_payment_transaction:{collected_fee:null,status:null},order_items:[{item_id:165329348,order_item_id:203580877,title:'Cassina 553 BOWY',price:328000,amount:1,status:'ordered',variation_id:null}]}};}
function decide(payload:unknown){const c=parseBaseOrder(payload,now)[0];return {c,d:automaticSaleDecision(c,['inventory'],{id:'inventory',quantity:1,name:c.name,updatedAt:'current'},DEFAULT_FEES,enabled)};}
test('actual BASE zero-discount and inactive coin transaction shape preserves exact totals and fees',()=>{
 const {c,d}=decide(fixture());assert.deepEqual(c.warnings,[]);assert.equal(c.orderTotal,328000);assert.equal(c.unitPrice!*c.quantity!+c.shipping!,c.orderTotal);assert.equal(c.confirmedLineFee,9840+11848);assert.equal(d.kind,'SELL');if(d.kind==='SELL'){assert.equal(d.request.salePrice,328000);assert.equal(d.request.saleCommission,21688);assert.equal(d.request.quantity,1);assert.equal(d.request.saleShippingReceived,0);}
 const p=fixture();p.order.order_discount.discount='0' as unknown as number;p.order.order_header_coin.discount='0' as unknown as number;assert.deepEqual(decide(p).c.warnings,[]);
});
test('nonzero, unknown, nested and malformed discount forms stay in normal review',()=>{
 const cases:Record<string,unknown>[]=[{order_discount:{discount:1}},{order_header_coin:{discount:'100'}},{order_discount:{}},{order_discount:{discount:null}},{order_discount:{discount:false}},{order_discount:{discount:{amount:0}}},{order_discount:{discount:0,unknown:0}},{order_discount:[]},{order_discount:{amount:0}},{coupon:{discount:0}},{discount_total:'unknown'},{order_header_coin:{discount:-1}},{order_header_coin:{discount:'0.0'}},{order_discount:{discount:0,note:'coupon'}},{order_discount:{discount:0,is_allocate_user_balance_log:1}},{coin_payment_transaction:{}},{coin_payment_transaction:{collected_fee:0,status:null}},{coin_payment_transaction:{collected_fee:null,status:{unknown:0}}},{coin_payment_transaction:{collected_fee:null,status:null,unknown:0}}];
 for(const change of cases){const p=fixture();Object.assign(p.order,change);const {c,d}=decide(p);assert(c.warnings.some(w=>w.includes('割引')),JSON.stringify(change));assert.deepEqual(d,{kind:'REVIEW',reason:'ORDER_REVIEW'});}
});
test('zero adjustments never bypass total differences, variations, cancellation or unpaid status',()=>{
 for(const change of [{total:327999},{shipping_fee:100},{fee_type:'unknown'}]){const p=fixture();Object.assign(p.order,change);assert.equal(decide(p).d.kind,'REVIEW');}
 const variation=fixture();variation.order.order_items[0].variation_id=5 as unknown as null;assert.equal(decide(variation).d.kind,'REVIEW');
 const cancelled=fixture();cancelled.order.cancelled=1 as unknown as null;assert.deepEqual(parseBaseOrder(cancelled,now),[]);
 const unpaid=fixture();unpaid.order.dispatch_status='unpaid';assert.deepEqual(decide(unpaid).d,{kind:'WAIT',reason:'WAITING_PAYMENT'});
});
test('a previous warning is replaced by fresh API parsing during ordinary reevaluation',()=>{
 const payload=fixture(),old={...parseBaseOrder(payload,now)[0],warnings:['注文に割引等の差額があります。販売単価と手数料を確認してください。']};
 assert.deepEqual(automaticSaleDecision(old,['inventory'],{id:'inventory',quantity:1,updatedAt:'v1'},DEFAULT_FEES,enabled),{kind:'REVIEW',reason:'ORDER_REVIEW'});
 const fresh={...parseBaseOrder(payload,now)[0],state:old.state,updatedAt:old.updatedAt,createdAt:old.createdAt,receivedAt:old.receivedAt};assert.equal(fresh.id,old.id);assert.equal(fresh.externalListingId,old.externalListingId);assert.equal(fresh.orderLineId,old.orderLineId);assert.equal(automaticSaleDecision(fresh,['inventory'],{id:'inventory',quantity:1,updatedAt:'v1'},DEFAULT_FEES,enabled).kind,'SELL');
});
