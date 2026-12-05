import assert from 'node:assert/strict';
import {test} from 'node:test';
import {previewPublicMarkdown,mercariPublicListingUrl,sortMarkdownRows,planMarkdownRow,type MarkdownRow,MARKDOWN_CHANNELS} from './markdown';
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

test('public preview is bound to the listing and preserves the send gate',()=>{
 const r=row(),id='2JZiQZS2jd6J48brsyRokD';
 r.mercariPublicUrl=mercariPublicListingUrl(id,'https://mercari-shops.com/products/'+id);
 assert.equal(r.mercariPublicUrl,'https://jp.mercari.com/shops/product/'+id);
 for(const bad of ['https://other.example/products/'+id,'https://mercari-shops.com/products/different','https://name@mercari-shops.com/products/'+id])assert.equal(mercariPublicListingUrl(id,bad),undefined);
 r.eligible=false;r.blockReason='再認証が必要';r.channels.MERCARI_SHOPS.currentPrice=null;
 assert.deepEqual(previewPublicMarkdown(r,'12500','8000')?.channels.map(c=>c.newPrice),[8000,11000,10500]);
 assert.equal(planMarkdownRow(r,8000).valid,false);
 assert.equal(r.channels.MERCARI_SHOPS.currentPrice,null);
 r.channels.BASE.currentPrice=null;
 assert.equal(previewPublicMarkdown(r,'12500','8000')?.valid,false);
});
test('sorting handles both directions, zero cost and unknown values',()=>{
 const rows=[{...row(),id:'unknown',sellingDays:null,totalCost:null},{...row(),id:'old',sellingDays:15,totalCost:0},{...row(),id:'recent',sellingDays:3,totalCost:6000}];
 const sort=(key:Parameters<typeof sortMarkdownRows>[1])=>sortMarkdownRows(rows,key,r=>r.id==='unknown'?null:r.id==='old'?5000:8000).map(r=>r.id);
 assert.deepEqual(sort('days-desc'),['old','recent','unknown']);
 assert.deepEqual(sort('days-asc'),['recent','old','unknown']);
 assert.deepEqual(sort('price-desc'),['recent','old','unknown']);
 assert.deepEqual(sort('price-asc'),['old','recent','unknown']);
 assert.deepEqual(sort('cost-desc'),['recent','old','unknown']);
 assert.deepEqual(sort('cost-asc'),['old','recent','unknown']);
 assert.equal(rows[0].id,'unknown');
});


test('reference prices preserve partial channel observations and never turn a blocked row into a write plan',async()=>{
 const {referenceMarkdownPrices}=await import('./markdown');
 const sample={...row(),eligible:false,blockReason:'MERCARI_AUTH_REQUIRED'};
 sample.channels.YAHOO.currentPrice=10000;sample.channels.BASE.currentPrice=12000;sample.channels.MERCARI_SHOPS.currentPrice=null;
 sample.mercariPublicUrl='https://jp.mercari.com/shops/product/abcdefgh';
 const trial=referenceMarkdownPrices(sample,'9000','11000');
 assert.equal(trial?.referenceOnly,true);assert.deepEqual(trial?.channels.map(c=>c.newPrice),[9000,11000,10000]);
 assert.equal(sample.eligible,false);assert.equal(planMarkdownRow(sample,9000).valid,false);
 assert.equal(referenceMarkdownPrices(sample,'10000'),null);
 const unknown=referenceMarkdownPrices({...sample,mercariPublicUrl:undefined},'9000','11000');assert.equal(unknown?.channels[2].newPrice,null);
 const historical={...sample,channels:{...sample.channels,YAHOO:{...sample.channels.YAHOO,currentPrice:null,lastObservedPrice:10000,lastObservedAt:'2026-12-01T00:00:00Z'},BASE:{...sample.channels.BASE,currentPrice:null,lastObservedPrice:12000,lastObservedAt:'2026-12-01T00:00:00Z'}}};const oldTrial=referenceMarkdownPrices(historical,'9000','11000');assert.deepEqual(oldTrial?.channels.map(c=>c.newPrice),[9000,11000,10000]);assert.match(oldTrial!.channels[0].source,/過去確認/);assert.equal(planMarkdownRow(historical,9000).valid,false);
});
