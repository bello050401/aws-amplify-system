import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const code=ts.transpileModule(readFileSync(new URL('./markdownServer.ts',import.meta.url),'utf8'),{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText;

test('first-time catalog loads and editors can refresh without changing prices',async()=>{
 let snapshot=null,refreshes=0;
 const exports={};
 const imports={
  'server-only':{},
  './wholesaleServer':{loadWholesale:async()=>({snapshotVersion:snapshot?.version??null,items:[],warnings:[],unlinkedCount:0})},
  './markdown':{MARKDOWN_CHANNELS:['YAHOO','BASE','MERCARI_SHOPS']},
  './markdownQueue':{markdownBindingContext:async()=>({manual:{snapshot},bindings:new Map(),unlinked:snapshot?[{productId:'123',title:'チェア',raw:'private'}]:[]}),readMarkdownPriceCaches:async()=>new Map(),readMarkdownBusyInventory:async()=>new Set()},
  './econveni/manualSync':{readManualSync:async()=>({snapshot}),refreshManualSync:async()=>{refreshes++;snapshot={version:'v1',checkedAt:new Date().toISOString()};}},
  './markdownWake':{wakeMarkdown:async()=>{throw Error('No price jobs expected');}},
 };
 vm.runInNewContext(code,{exports,require:id=>{assert.ok(id in imports,id);return imports[id];}});
 assert.equal((await exports.loadMarkdown('ADMIN')).snapshotVersion,null);
 await assert.rejects(exports.refreshMarkdownCatalog('VIEWER'),/編集権限/);
 assert.equal(refreshes,0);
 await exports.refreshMarkdownCatalog('EDITOR');
 const updated=await exports.loadMarkdown('EDITOR');
 assert.equal(updated.snapshotVersion,'v1');
 assert.equal(JSON.stringify(updated.unlinked),JSON.stringify([{productId:'123',title:'チェア'}]));
 await exports.refreshMarkdownCatalog('EDITOR');
 assert.equal(refreshes,1);
});
