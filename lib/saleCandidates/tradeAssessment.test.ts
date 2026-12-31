import {test} from 'node:test';
import assert from 'node:assert/strict';
import {automaticSaleDecision} from './automationPolicy';
import {approvedTrade,tradeContext,type Assessment} from './tradeAssessment';
import {DEFAULT_FEES} from './model';
import {parsePurchaseMail} from './mailParser';
import {saleAmounts} from '../inventory/salePricing';
import {extendPurchaseCost} from '../inventory/purchaseCost';
const now='2026-12-31T10:00:00Z',cutoff='2026-12-30T12:00:00Z';
const c=parsePurchaseMail({gmailId:'qa',from:'auction-master@mail.yahoo.co.jp',subject:'即決価格での落札：木製チェア2脚セット(r1240092475)',receivedAt:now,authenticatedYahooSender:true,text:'商品：木製チェア2脚セット\nオークションID：r1240092475\n落札価格：10000 円\n落札数量：1\n送料：1000 円'})[0];
const item={id:'chair',quantity:3,name:'木製チェア',updatedAt:now,purchasePrice:3000};
const t=tradeContext(c,item);
const a:Assessment={key:t.key,outcome:'RESERVE',units:1,pieces:2,subtotal:10000,remaining:1,sku:item.id,basis:'注文と商品を照合',risks:'重複なし確認',next:'残り一脚で照合',channels:{BASE:{listing:'123',pack:1}},screen:{order:c.orderId,listing:c.externalListingId!,units:1,subtotal:10000,pieces:2,reference:'落札画面で2脚を確認'}};
test('one commercial unit, two physical items, one remaining, no double price or unpaid fee',()=>{
 const d=automaticSaleDecision(c,[item.id],item,DEFAULT_FEES,cutoff,a);
 assert.equal(d.kind,'SELL');if(d.kind!=='SELL')return;
 assert.deepEqual(saleAmounts(d.request.pricing!),{quantity:2,salePrice:10000,saleCommission:null});
 assert.equal(d.request.quantity,2);assert.equal(d.request.awaitingYahooPayment,true);
 assert.equal(extendPurchaseCost(item.purchasePrice,d.request.quantity).purchasePrice,6000);
});
test('changed order or stock requires a fresh judgment',()=>{
 for(const context of [tradeContext({...c,unitPrice:9000},item),tradeContext(c,{...item,updatedAt:'changed'})])assert.equal(approvedTrade(context,a),false);
});
test('no guess on ambiguous, conflicting or stale evidence',()=>{
 for(const change of [{outcome:'CONFLICT'},{screen:undefined},{screen:{...a.screen,order:'wrong'}},{pieces:1,remaining:2,screen:{...a.screen,pieces:1}},{remaining:2},{subtotal:20000},{sku:'other'},{channels:undefined},{outcome:'SALE'}])assert.equal(approvedTrade(t,{...a,...change} as Assessment),false);
});
