import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
for(const route of ['inventory/turnover/data','mobile/sales/turnover']){
 test(route+' authenticates and validates before reading, never writes',async()=>{
  const mock={
   'next/server':'export const NextResponse=Response;',
   '@/lib/inventory/turnover/api':'export const turnoverAdmin=async()=>globalThis.auth;export const reply=(v,status=200)=>Response.json(v,{status});',
   '@/lib/mobile/session':"export const requireMobileFeature=async()=>({ok:true,role:globalThis.auth?'ADMIN':'STAFF',owner:'test'});",
   '@/lib/inventory/turnover/monthlyStore':"export const validMonth=m=>m==='2026-12';export const loadMonth=async month=>{globalThis.calls++;return {month}}"
  };
  const result=await build({entryPoints:['app/api/'+route+'/route.ts'],bundle:true,write:false,platform:'node',format:'esm',plugins:[{name:'boundaries',setup(b){
   b.onResolve({filter:/.*/},a=>Object.hasOwn(mock,a.path)?{path:a.path,namespace:'qa'}:undefined);
   b.onLoad({filter:/.*/,namespace:'qa'},a=>({contents:mock[a.path]}));
  }}]});
  const handler=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
  const get=m=>handler.GET(new Request('https://example.test/?month='+m));
  globalThis.calls=0;globalThis.auth=null;
  assert.equal((await get('2026-12')).status,403);
  globalThis.auth='ok';assert.equal((await get('invalid')).status,400);assert.equal(globalThis.calls,0);
  assert.equal((await get('2026-12')).status,200);assert.equal(globalThis.calls,1);
  assert.equal(handler.POST,undefined);
 });
}