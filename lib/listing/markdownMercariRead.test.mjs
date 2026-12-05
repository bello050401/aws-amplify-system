import assert from 'node:assert/strict';import {test} from 'node:test';import vm from 'node:vm';import {readFileSync} from 'node:fs';import ts from 'typescript';
const code=ts.transpileModule(readFileSync(new URL('./markdownMercari.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function fixture(status,shopMatched=false,readStatus='VERIFIED'){
 const binding={inventoryId:'inventory-1',remoteProductId:'listing-1',shopId:'shop',fingerprint:'binding',source:'manual',managementCode:null};
 const imports={'node:crypto':{},'./markdownBase':{},'./mercariBridge/webHttpObservedProductContract':{},'./mercariBridge/webHttpRuntime':{createMercariHttpsRuntime:()=>({readSession:async()=>({expiresAtMs:Date.now()+3600000})})},'./mercariBridge/webHttpReadOnlyClient':{openMercariWebHttpCookieReadOnly:async()=>({status:'READY',client:{verifyTargetShop:async()=>({status,shopMatched}),readProduct:async()=>({status:readStatus,product:null})}})},'./mercariBridge/webHttpSendReservation':{},'./mercariBridge/webHttpDraftJob':{WEB_HTTP_SHOP_ID:'shop'},'./mercariMutationIdentity':{resolveMercariMutationIdentity:async()=>binding}};
 const exports={};vm.runInNewContext(code,{exports,require:id=>{assert.ok(id in imports,id);return imports[id]}});return exports;
}
test('Mercari unavailable shop evidence stays unverified; only explicit mismatch or auth status is labeled as such',async()=>{
 for(const [status,expected] of [['REMOTE_UNVERIFIED','MERCARI_SESSION_UNVERIFIED'],['SHOP_MISMATCH','MERCARI_SHOP_MISMATCH'],['AUTH_REQUIRED','MERCARI_AUTH_REQUIRED']])await assert.rejects(fixture(status).observeMarkdownMercari('inventory-1','listing-1'),new RegExp(expected));
 await assert.rejects(fixture('VERIFIED',true,'AUTH_REQUIRED').observeMarkdownMercari('inventory-1','listing-1'),/MERCARI_AUTH_REQUIRED/);
});
