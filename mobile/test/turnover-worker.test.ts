import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {webcrypto} from 'node:crypto';
import {fetchBrowserTurnoverReport} from '../src/runtime/turnoverWorker';
const compiled=ts.transpileModule(readFileSync(new URL('../src/workers/turnoverReport.worker.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
test('worker preserves legacy calculation and enables actuals only when explicitly requested',async()=>{
 const calls:any[][]=[],messages:any[]=[],scope:any={};
 vm.runInNewContext(compiled,{exports:{},globalThis:scope,crypto:webcrypto,TextEncoder,require:()=>({buildTurnoverReport:(...args:any[])=>{calls.push(args);return {mode:args[5]};}})});
 const input={owner:'admin',data:{records:[]},saved:{revision:1,overrides:{}}};scope.postMessage=(message:any)=>messages.push(message);
 await scope.onmessage({data:input});await scope.onmessage({data:{...input,actualsOnly:true}});
 assert.equal(calls.length,2);assert.equal(calls[0][5].actualsOnly,false);assert.equal(calls[1][5].actualsOnly,true);assert.equal(calls[0][3],calls[1][3]);assert.equal(messages.every(m=>m.ok),true);
});
test('new PWA requests actuals after confirming access and terminates its worker',async()=>{
 const paths:string[]=[],sent:any[]=[],worker:any={terminate(){this.terminated=true;},postMessage(message:any){sent.push(message);queueMicrotask(()=>this.onmessage({data:{ok:true,report:{schemaVersion:1,owner:'admin',history:{monthlySaleDurations:[]},simulation:{candidates:[],stockTotal:0}}}}));}};
 const result=await fetchBrowserTurnoverReport('admin',{origin:'https://example.test',createWorker:url=>{assert.equal(url,'https://example.test/staff-app/turnover-report-worker.js');return worker;},read:async(path)=>{paths.push(path);return Response.json(path==='/api/mobile/session'?{owner:'admin',role:'ADMIN',features:{sales:true}}:path.endsWith('/data')?{records:[]}:{revision:1,overrides:{}});}});
 assert.equal(result.owner,'admin');assert.equal(sent[0].actualsOnly,true);assert.equal(paths.filter(p=>p==='/api/mobile/session').length,2);assert.equal(worker.terminated,true);
});
test('native application requests actuals view while keeping snapshot paging',()=>{
 const service=readFileSync(new URL('../src/runtime/service.ts',import.meta.url),'utf8');assert.match(service,/\/api\/mobile\/sales\/turnover\?view=actuals&stockOffset=/);assert.match(service,/snapshotToken=.*encodeURIComponent\(snapshotToken\)/);
});
