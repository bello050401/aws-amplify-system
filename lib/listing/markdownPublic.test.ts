import test from 'node:test';import assert from 'node:assert/strict';
import {parsePublicMarkdownPrice,readPublicMarkdownPrice} from './markdownPublic';
const id='abcdefgh',url='https://jp.mercari.com/shops/product/'+id;
const product=()=>({'@type':'Product',url,offers:{'@type':'Offer',price:'12000',priceCurrency:'JPY',availability:'https://schema.org/InStock'}});
const html=(value:unknown)=>'<html><script type="application/ld+json">'+JSON.stringify(value)+'</script></html>';
test('accepts only the uniquely identified public JPY in-stock product offer',()=>{assert.equal(parsePublicMarkdownPrice(html(product()),id),12000);assert.equal(parsePublicMarkdownPrice(html({'@graph':[product()]}),id),12000);});
test('recommendations, duplicate offers, foreign currency, sold-out and malformed prices stay unknown',()=>{
 for(const p of [{...product(),url:url+'other'},{...product(),'@id':url+'other'}, {...product(),offers:[product().offers,product().offers]},...['USD',''].map(priceCurrency=>({...product(),offers:{...product().offers,priceCurrency}})),...['https://schema.org/OutOfStock',''].map(availability=>({...product(),offers:{...product().offers,availability}})),...['1,200','12000.5','0','100','1e4'].map(price=>({...product(),offers:{...product().offers,price}}))])assert.equal(parsePublicMarkdownPrice(html(p),id),null);
 assert.equal(parsePublicMarkdownPrice(html([product(),product()]),id),null);assert.equal(parsePublicMarkdownPrice('captcha'+html(product()),id),null);assert.equal(parsePublicMarkdownPrice('<div>おすすめ ¥12000</div>',id),null);
});
test('fixed public GET sends no session and refuses redirects, blocks and changed destinations',async()=>{
 let calls=0;
 const transport:typeof fetch=async(input,init)=>{calls++;assert.ok(init);assert.equal(input,url);assert.equal(init.method,'GET');assert.equal(init.credentials,'omit');assert.equal(init.redirect,'manual');assert.deepEqual(init.headers,{Accept:'text/html'});return new Response(html(product()),{headers:{'content-type':'text/html'}});};
 assert.equal((await readPublicMarkdownPrice(id,url,transport)).price,12000);assert.equal(calls,1);
 assert.equal((await readPublicMarkdownPrice(id,'https://other.example/'+id,transport)).price,null);assert.equal(calls,1);
 for(const status of [302,403,429,500])assert.equal((await readPublicMarkdownPrice(id,url,(async()=>new Response('',{status})) as typeof fetch)).price,null);
 assert.equal((await readPublicMarkdownPrice(id,url,(async()=>new Response(html(product()),{headers:{'content-type':'application/json'}})) as typeof fetch)).price,null);
 assert.equal((await readPublicMarkdownPrice(id,url,(async()=>{throw Error('blocked');}) as typeof fetch)).price,null);
});


test('429 preserves Retry-After and stops rather than retrying the public endpoint',async()=>{
 let calls=0;const result=await readPublicMarkdownPrice(id,url,(async()=>{calls++;return new Response('',{status:429,headers:{'retry-after':'120'}});}) as typeof fetch);
 assert.equal(calls,1);assert.equal(result.price,null);assert.equal(result.stopBatch,true);assert.equal(result.retryAfterSeconds,120);
});
