import {test} from 'node:test';import assert from 'node:assert/strict';
import {priceEditPreviewRequest,priceEditFinalRequest,priceEditFingerprint} from './priceEdit';
const edit=(extra='')=>`<form name="auction" method="post" action="/sell/jp/show/preview"><input name="aID" value="l1253936497"><input name="mode" value="update"><input name=".crumb" value="fresh"><input name="md5" value="fresh"><input name="Title" value="保持する商品名"><input name="salesmode" value="buynow"><input name="BidOrBuyPrice" value="10000"><textarea name="Description">説明を保持</textarea><input name="shipping" value="buyer" disabled><input name="ImageFullPath1" value="https://auctions.c.yimg.jp/photo.jpg">${extra}</form>`;
const button=`<button id="btnEditConfirm_down" onclick="auc_submitpreview_disabled();previewPcSubmit(document.auction, 'https://auctions.yahoo.co.jp/sell/jp/config/submit', '', '', 'UTF-8');"></button>`;
const final=(change='')=>`<form name="auction" method="post">${Object.entries({aID:'l1253936497',mode:'update',salesmode:'buynow',comefrprv:'1','.crumb':'fresh2',md5:'fresh2',Title:'保持する商品名',BidOrBuyPrice:'8000',StartPrice:'8000',ImageFullPath1:'https://auctions.c.yimg.jp/photo.jpg'}).map(([k,v])=>`<input type="hidden" name="${k}" value="${v}">`).join('')}${change}</form>${button}`;
test('preview changes only price and carries successful controls without enabling disabled shipping',()=>{
 const body=priceEditPreviewRequest(edit(), 'l1253936497',10000,8000);assert.equal(body.get('BidOrBuyPrice'),'8000');assert.equal(body.get('Description'),'説明を保持');assert.equal(body.has('shipping'),false);
 assert.equal(body.get('Title'),'保持する商品名');assert.equal(body.get('ImageFullPath1'),'https://auctions.c.yimg.jp/photo.jpg');
});
test('rejects external destination, changed auction, price increase and duplicate price controls',()=>{
 for(const html of [edit().replace('/sell/jp/show/preview','https://evil.example/'),edit().replace('l1253936497','l1253936498'),edit('<input name="BidOrBuyPrice" value="10000">')])assert.throws(()=>priceEditPreviewRequest(html,'l1253936497',10000,8000));
 assert.throws(()=>priceEditPreviewRequest(edit(),'l1253936497',10000,11000));
});
test('final accepts same-ID update only and rejects altered photos or unobserved fields',()=>{
 const source=priceEditPreviewRequest(edit(),'l1253936497',10000,8000);assert.equal(priceEditFinalRequest(final(),'l1253936497',8000,source).get('mode'),'update');
 for(const html of [final().replace('value="update"','value="submit"'),final().replace('photo.jpg','changed.jpg'),final('<input type="hidden" name="featuredAmount" value="500">'),final().replace('btnEditConfirm_down','different')])assert.throws(()=>priceEditFinalRequest(html,'l1253936497',8000,source));
});
test('nonprice fingerprint ignores fresh tokens but catches description changes',()=>{
 const a=priceEditPreviewRequest(edit(),'l1253936497',10000,8000),b=new URLSearchParams(a);b.set('.crumb','next');assert.equal(priceEditFingerprint(a),priceEditFingerprint(b));b.set('Description','別の商品');assert.notEqual(priceEditFingerprint(a),priceEditFingerprint(b));
});
