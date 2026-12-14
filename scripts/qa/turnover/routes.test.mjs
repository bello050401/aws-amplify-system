import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';

// Compile the native route with its database and session boundaries substituted.
// The parser, permissions, optimistic revision checks and responses are the production implementation.
async function route(name) {
  const root=fileURLToPath(new URL('../../../',import.meta.url));
  const mock={
    'server-only':'',
    '@/lib/inventory/turnover/api':`export const turnoverAdmin=async()=>globalThis.turnoverQa.owner;
      export const reply=(value,status=200)=>Response.json(value,{status});`,
    '@/lib/inventory/categoryPersistence':`export const inventoryDdb={send:command=>globalThis.turnoverQa.send(command)};
      export const inventoryTable=model=>model;`,
    '@aws-sdk/lib-dynamodb':`export class GetCommand{constructor(input){this.input=input;this.method='get'}}
      export class PutCommand{constructor(input){this.input=input;this.method='put'}}`,
    '@/lib/inventory/turnover/companyData':`export const loadTurnoverData=()=>globalThis.turnoverQa.data();`
  };
  const result=await build({absWorkingDir:root,entryPoints:['app/api/inventory/turnover/'+name+'/route.ts'],
    bundle:true,write:false,platform:'node',format:'esm',plugins:[{name:'test-boundaries',setup(b){
      b.onResolve({filter:/.*/},args=>Object.hasOwn(mock,args.path)?{path:args.path,namespace:'qa'}:undefined);
      b.onLoad({filter:/.*/,namespace:'qa'},args=>({contents:mock[args.path],loader:'js'}));
    }}]});
  return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
}
const settings=await route('settings'),data=await route('data');
const put=(body,origin='https://admin.test')=>new Request('https://admin.test/api/inventory/turnover/settings',{
  method:'PUT',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
test('sales API enforces authorization before any data read or write',async()=>{
  let calls=0;
  globalThis.turnoverQa={owner:null,send(){calls++},data(){calls++}};
  assert.equal((await data.GET()).status,403);
  assert.equal((await settings.GET()).status,403);
  assert.equal((await settings.PUT(put({revision:0,overrides:{}}))).status,403);
  assert.equal(calls,0);
});
test('a settings edit is scoped, revision-checked, validated and refuses cross-origin requests',async()=>{
  const commands=[];
  let item;
  globalThis.turnoverQa={owner:'test-admin',send:async c=>{
    commands.push(c);
    if(c.method==='get')return {Item:item};
    if(item && c.input.ExpressionAttributeValues?.[':expected']!==item.revision)
      throw Object.assign(new Error(),{name:'ConditionalCheckFailedException'});
    item=c.input.Item;return {};
  }};
  const initial=await settings.GET();
  assert.deepEqual(await initial.json(),{revision:0,overrides:{}});
  assert.equal((await settings.PUT(put({revision:0,overrides:{months:0}}))).status,400);
  assert.equal((await settings.PUT(put({revision:0,overrides:{}},'https://other.test'))).status,403);
  assert.equal((await settings.PUT(put({revision:0,overrides:{note:'x'.repeat(17000)}}))).status,413);
  assert.equal(commands.length,1);
  assert.deepEqual(await (await settings.PUT(put({revision:0,overrides:{months:12}}))).json(),{revision:1});
  const first=commands.at(-1).input;
  assert.equal(first.ConditionExpression,'attribute_not_exists(#id)');
  assert.deepEqual([first.TableName,item.scope,item.id],['InventoryAnalysisMetadata','turnover-settings','current']);
  assert.equal((await settings.PUT(put({revision:0,overrides:{}}))).status,409);
  assert.deepEqual(await (await settings.PUT(put({revision:1,overrides:{}}))).json(),{revision:2});
  assert.equal(commands.at(-1).input.ConditionExpression,'#rev = :expected');
  assert.deepEqual(await (await settings.GET()).json(),{revision:2,overrides:{}});
});
test('data read failures do not become an empty historical dataset',async()=>{
  globalThis.turnoverQa={owner:'test-admin',data(){throw new Error('offline')}};
  assert.equal((await data.GET()).status,503);
  delete globalThis.turnoverQa;
});
