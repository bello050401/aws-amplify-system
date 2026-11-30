import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
const code=ts.transpileModule(readFileSync(new URL('./markdownPublicPriceServer.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function setup({bindings=[{channel:'MERCARI_SHOPS',listingId:'AbCdEf123456',productId:'remote'}],fail=false}={}){
 const calls=[];const exports={};
 const imports={'server-only':{},'./markdownQueue':{markdownBindingContext:async()=>({bindings:new Map([['inventory-123',bindings]]),manual:{snapshot:{products:[{productId:'remote',channels:{MERCARI_SHOPS:{listingUrl:'https://jp.mercari.com/shops/product/AbCdEf123456'}}}]}}})},'./markdownPublicPrice':{fetchPublicMarkdownPrice:async(...args)=>{calls.push(args);if(fail)throw Error('private upstream details');return {price:19000};}}};
 vm.runInNewContext(code,{exports,Map,Date,require:id=>{assert.ok(id in imports,'unexpected dependency '+id);return imports[id];}});return {calls,read:exports.readPublicMarkdownPrice};
}
test('single bound item read never imports a mutation path, and rate-limits further clicks',async()=>{
 const {read,calls}=setup();assert.equal((await read('actor','inventory-123')).price,19000);assert.deepEqual(calls,[['AbCdEf123456','https://jp.mercari.com/shops/product/AbCdEf123456']]);
 await assert.rejects(read('actor','inventory-123'),/少し待って/);assert.equal(calls.length,1);
});
test('invalid actor/id, missing or ambiguous binding cannot cause a network read',async()=>{
 for(const bindings of [[],[{channel:'MERCARI_SHOPS'}, {channel:'MERCARI_SHOPS'}]]){const {read,calls}=setup({bindings});await assert.rejects(read('actor','inventory-123'));assert.equal(calls.length,0);}
 const {read,calls}=setup();await assert.rejects(read('','inventory-123'));await assert.rejects(read('actor','https://evil.example'));await assert.rejects(read('other','unknown-123'));assert.equal(calls.length,0);
});
test('upstream failures stop subsequent requests and do not expose private diagnostics',async()=>{
 const {read,calls}=setup({fail:true});await assert.rejects(read('actor','inventory-123'),error=>!error.message.includes('private'));await assert.rejects(read('actor','inventory-123'),/少し待って/);assert.equal(calls.length,1);
});
