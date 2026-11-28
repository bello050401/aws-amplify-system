import assert from 'node:assert/strict';
import {test} from 'node:test';
import {planMarkdownRow,type MarkdownRow,MARKDOWN_CHANNELS} from './markdown';
const row=():MarkdownRow=>({id:'inventory-1',name:'商品',displayId:'1',imageUrl:null,updatedAt:'2026-11-28T00:00:00Z',purchaseAmount:5000,shipping:0,totalCost:5000,sellingDays:10,quantity:3,saleStartDate:'2026-11-18',alreadyWholesale:false,eligible:true,
 channels:{YAHOO:{currentPrice:10000,active:true,listingId:'yahoo-1'},BASE:{currentPrice:13000,active:true,listingId:'base-1'},MERCARI_SHOPS:{currentPrice:12500,active:true,listingId:'mercari-1'}}});
test('keeps each individual shipping difference, independent of physical quantity',()=>{
 const p=planMarkdownRow(row(),8000);assert.equal(p.valid,true);assert.deepEqual(p.channels.map(c=>c.newPrice),[8000,11000,10500]);
});
test('rejects missing differences; keeps observed negative differences while new price stays positive',()=>{
 const r=row();r.channels.BASE.currentPrice=null;assert.equal(planMarkdownRow(r,8000).valid,false);
 r.channels.BASE.currentPrice=9000;assert.equal(planMarkdownRow(r,8000).valid,true);assert.equal(planMarkdownRow(r,8000).channels[1].newPrice,7000);
 r.channels.BASE.currentPrice=1000;assert.equal(planMarkdownRow(r,8000).valid,false);
});
test('rejects unsafe amounts and price increases',()=>{
 for(const amount of [0,-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,10000,11000])assert.equal(planMarkdownRow(row(),amount).valid,false);
});
test('blocks stale, ambiguous or unverified rows and missing Yahoo baseline',()=>{
 const r=row();r.eligible=false;r.blockReason='情報が古い';assert.equal(planMarkdownRow(r,8000).reason,'情報が古い');
 r.eligible=true;delete r.blockReason;r.channels.YAHOO.currentPrice=null;assert.equal(planMarkdownRow(r,8000).valid,false);
});
test('no mutation to source data and integer differences per channel',()=>{
 const r=row(),before=structuredClone(r);planMarkdownRow(r,9999);assert.deepEqual(r,before);
 for(const ch of MARKDOWN_CHANNELS)assert.ok(Number.isSafeInteger(r.channels[ch].currentPrice));
});
