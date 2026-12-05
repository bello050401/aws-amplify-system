import assert from 'node:assert/strict';import {test} from 'node:test';import vm from 'node:vm';import {readFileSync} from 'node:fs';import ts from 'typescript';
const code=ts.transpileModule(readFileSync(new URL('./markdown.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
test('selected price action returns only deliberate rejection messages and verifies access before server work',async()=>{
 class Rejected extends Error{}let allowed=true,mode='ok',calls=0;
 const exports={},imports={'@/lib/amplify/requireInventoryUser':{getVerifiedInventoryAccess:async()=>allowed?{kind:'authorized',role:'EDITOR'}:{kind:'unauthorized'}},'@/lib/listing/markdownServer':{requestSelectedMarkdownPrices:async()=>{calls++;if(mode==='rejected')throw new Rejected('前回の価格確認が完了待ちです。');if(mode==='unexpected')throw Error('unexpected-internal-failure');return {requestedAt:'2026-12-05T01:00:00Z',items:[]};}},'@/lib/listing/markdownQueue':{MarkdownRequestRejected:Rejected}};
 vm.runInNewContext(code,{exports,require:id=>{assert.ok(id in imports,id);return imports[id]}});
 assert.equal((await exports.requestSelectedMarkdownPricesAction({})).requestedAt,'2026-12-05T01:00:00Z');mode='rejected';const rejected=await exports.requestSelectedMarkdownPricesAction({});assert.equal(rejected.kind,'rejected');assert.match(rejected.message,/完了待ち/);
 mode='unexpected';await assert.rejects(exports.requestSelectedMarkdownPricesAction({}));const before=calls;allowed=false;await assert.rejects(exports.requestSelectedMarkdownPricesAction({}));assert.equal(calls,before);
});
