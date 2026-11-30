import assert from 'node:assert/strict';
import test from 'node:test';
import {parsePublicMarkdownPrice,fetchPublicMarkdownPrice} from './markdownPublicPrice';
const id='AbCdEf123456',url='https://jp.mercari.com/shops/product/'+id;
const product={ '@type':'Product',url,offers:{'@type':'Offer',price:'19000',priceCurrency:'JPY',availability:'https://schema.org/InStock'}};
const html=(value:unknown)=>`<script type="application/ld+json">${JSON.stringify(value)}</script>`;
test('matching single active JPY Product yields a trial price, not recommendations',()=>{
 assert.equal(parsePublicMarkdownPrice(html([{'@type':'Product',url:url+'other',offers:{price:1}},product]),id),19000);
 assert.equal(parsePublicMarkdownPrice(html({'@graph':[product]}),id),19000);
});
test('ambiguous, mismatched, sold, unknown-currency or malformed data fails closed',()=>{
 for(const value of [[product,product],{...product,url:'https://example.com/'}, {...product,offers:{...product.offers,priceCurrency:'USD'}},{...product,offers:{...product.offers,availability:'https://schema.org/OutOfStock'}},{...product,offers:{...product.offers,price:'1,900'}},{...product,offers:[product.offers,product.offers]}, {...product,offers:{...product.offers,url:'https://example.com/'}}])assert.throws(()=>parsePublicMarkdownPrice(html(value),id));
 assert.throws(()=>parsePublicMarkdownPrice('<html>19000 CAPTCHA</html>',id));
});
test('exactly one anonymous GET to canonical public URL, with no redirect or retries',async()=>{
 const calls:{url:unknown;init:RequestInit|undefined}[]=[];
 const read:typeof fetch=async(input,init)=>{calls.push({url:input,init});return new Response(html(product),{headers:{'Content-Type':'text/html'}});};
 const result=await fetchPublicMarkdownPrice(id,'https://mercari-shops.com/products/'+id,read);
 assert.equal(result.price,19000);assert.equal(result.url,url);assert.equal(calls.length,1);
 assert.equal(calls[0].url,url);assert.equal(calls[0].init?.redirect,'error');assert.equal(calls[0].init?.credentials,'omit');assert.equal(calls[0].init?.method,'GET');
 let invalidCalls=0;await assert.rejects(fetchPublicMarkdownPrice(id,'http://127.0.0.1/',async()=>{invalidCalls++;return new Response();}));assert.equal(invalidCalls,0);
});
test('403/429, redirects, non-HTML, oversized pages and network failures stop once',async()=>{
 for(const response of [new Response('',{status:403}),new Response('',{status:429}),new Response('',{status:302}),new Response('{}',{headers:{'Content-Type':'application/json'}}),new Response('x'.repeat(2_000_001),{headers:{'Content-Type':'text/html'}})]){
  let count=0;await assert.rejects(fetchPublicMarkdownPrice(id,url,async()=>{count++;return response;}));assert.equal(count,1);
 }
 let count=0;await assert.rejects(fetchPublicMarkdownPrice(id,url,async()=>{count++;throw Error('restricted');}));assert.equal(count,1);
});
