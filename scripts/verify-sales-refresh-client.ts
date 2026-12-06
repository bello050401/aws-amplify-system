import assert from 'node:assert/strict';
import {waitForSalesRefresh} from '../lib/inventory/salesRefreshClient';

async function main(){
 const runId='2026-12-06T12:00:00.000Z';
 const methods:string[]=[];
 const result=await waitForSalesRefresh({url:'/refresh',pollIntervalMs:1,fetcher:async(input,init)=>{
  methods.push(init!.method!);
  if(methods.length>1)assert.match(String(input),/runId=/);
  return Response.json({runId,state:methods.length<3?'pending':'success'});
 }});
 assert.equal(result.state,'success');assert.deepEqual(methods,['POST','GET','GET']);
 for(const state of ['failed','timeout'])await assert.rejects(waitForSalesRefresh({url:'/refresh',fetcher:async()=>Response.json({runId,state})}));
 let count=0;
 await assert.rejects(waitForSalesRefresh({url:'/refresh',pollIntervalMs:1,fetcher:async()=>Response.json({runId:count++?'different':runId,state:count===1?'pending':'success'})}));
 await assert.rejects(waitForSalesRefresh({url:'/refresh',requestTimeoutMs:5,fetcher:async()=>new Promise(()=>{})}));
 const controller=new AbortController();controller.abort();
 await assert.rejects(waitForSalesRefresh({url:'/refresh',signal:controller.signal,fetcher:async()=>{throw Error('must not call');}}));
 console.log('PASS refresh client: one POST, polls, success, failure, timeout, mismatched generation, request timeout, cancellation');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
