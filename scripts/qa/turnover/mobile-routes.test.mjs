import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../../../',import.meta.url));
const mock={
  'next/server':`export class NextResponse {static json(value,init={}){return Response.json(value,init)}}`,
  '@/lib/amplify/requireInventoryUser':`export const getVerifiedInventoryAccess=async()=>globalThis.mobileTurnoverQa.access;`,
  '@/lib/inventory/turnover/reportService':`export const loadMobileTurnoverReport=(...args)=>globalThis.mobileTurnoverQa.read(...args);`
};
const bundle=await build({absWorkingDir:root,entryPoints:['app/api/mobile/sales/turnover/route.ts'],bundle:true,write:false,
  platform:'node',format:'esm',plugins:[{name:'mobile-boundaries',setup(b){
    b.onResolve({filter:/.*/},args=>Object.hasOwn(mock,args.path)?{path:args.path,namespace:'qa'}:undefined);
    b.onLoad({filter:/.*/,namespace:'qa'},args=>({contents:mock[args.path],loader:'js'}));
  }}]});
const route=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const req=query=>new Request('https://admin.test/api/mobile/sales/turnover'+(query?'?'+query:''));
const admin=(groups=['ADMIN'])=>({kind:'authorized',owner:'verified-owner',role:'ADMIN',groups});

test('mobile turnover route verifies credential, sales-feature gate and ADMIN before source/calculation access',async()=>{
  let calls=0;
  globalThis.mobileTurnoverQa={read(){calls++;throw Error('should never read');}};
  for(const [access,status] of [[{kind:'signed-out'},401],[{kind:'signed-in-not-authorized'},403],
    [{kind:'temporarily-unavailable'},503],[{...admin(['EDITOR']),role:'EDITOR'},403],
    [{...admin(['VIEWER']),role:'VIEWER'},403],[admin(['ADMIN','MOBILE_HIDE_SALES']),403],[{...admin(),owner:''},401]]){
    globalThis.mobileTurnoverQa.access=access;
    const response=await route.GET(req());assert.equal(response.status,status);
    assert.equal(response.headers.get('Cache-Control'),'private, no-store');assert.equal(response.headers.get('Vary'),'Cookie');
  }
  assert.equal(calls,0);
  assert.equal(route.POST,undefined);assert.equal(route.PUT,undefined);assert.equal(route.maxDuration,30);
});

test('read-only report passes only verified owner/page and rejects unsafe parameters and changed snapshots',async()=>{
  const calls=[],token='a'.repeat(64);
  globalThis.mobileTurnoverQa={access:admin(),read(...args){calls.push(args);return {schemaVersion:1,owner:args[0],snapshot:{token}};}};
  for(const query of ['owner=attacker','stockLimit=1001','stockOffset=-1','stockLimit=0','stockOffset=1.1',
    'stockOffset=0&stockOffset=1','snapshotToken=nope','view=unsupported','view=actuals&view=actuals'])assert.equal((await route.GET(req(query))).status,422);
  assert.equal(calls.length,0);
  const response=await route.GET(req('stockOffset=2&stockLimit=50&snapshotToken='+token));
  assert.equal(response.status,200);assert.deepEqual(calls,[['verified-owner',2,50,false]]);
  assert.equal((await route.GET(req('view=actuals'))).status,200);
  assert.deepEqual(calls.at(-1),['verified-owner',0,1000,true]);
  const changed=await route.GET(req('snapshotToken='+'b'.repeat(64)));
  assert.equal(changed.status,409);assert.deepEqual(await changed.json(),{error:'TURNOVER_SNAPSHOT_CHANGED'});
  globalThis.mobileTurnoverQa.read=()=>{throw Error('secret internal source diagnostics');};
  const failed=await route.GET(req());assert.equal(failed.status,503);
  assert.deepEqual(await failed.json(),{error:'TURNOVER_UNAVAILABLE'});
});
