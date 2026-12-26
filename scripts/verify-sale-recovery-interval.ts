import {test} from 'node:test';
import assert from 'node:assert/strict';
import {GetCommand,type DynamoDBDocumentClient} from '@aws-sdk/lib-dynamodb';
import {importPurchases} from '../lib/saleCandidates/importer';
import {importBaseOrdersCore} from '../lib/saleCandidates/baseImportCore';
import {PURCHASE_QUERY_VERSION} from '../lib/saleCandidates/mailParser';

test('Gmail recovery never suppresses independent BASE polling',async()=>{
 for(const [scenario,skip] of Object.entries({recent:true,expired:false,future:false,partial:false,error:false,event:false,legacy:false})){
  const age=scenario==='future'?-60000:scenario==='expired'?31*60000:10*60000;
  const state={queryVersion:PURCHASE_QUERY_VERSION,lastCompletedAt:new Date(Date.now()-age).toISOString(),
    ...(scenario==='partial'?{scanQuery:'pending',start:'2026-12-01 00:00:00'}:{}),...(scenario==='error'?{error:'retry'}:{})};
  const db={send:async(cmd:unknown)=>cmd instanceof GetCommand?{Item:state}:{}} as unknown as DynamoDBDocumentClient;
  const opts={slowRecovery:scenario!=='legacy',eventDriven:scenario==='event'};
  const reader=async():Promise<never>=>{throw Error('FIXTURE_EXTERNAL_READ');};
  const gmail=await importPurchases(db,'fixture',reader,opts);
  const base=await importBaseOrdersCore(db,'fixture',reader,fetch,opts);
  assert.equal(Boolean(gmail.skipped),skip,'gmail '+scenario);
  assert.equal(Boolean(base.skipped),false,'BASE '+scenario);
 }
});

test('BASE coalesces simultaneous reads but polls again within one minute',async()=>{
 for(const age of [2000,45000,60000,90000]){
  for(const eventDriven of [false,true]){
   const lastAttemptAt=new Date(Date.now()-age).toISOString();
   const db={send:async(cmd:unknown)=>cmd instanceof GetCommand?{Item:{lastAttemptAt,lastCompletedAt:lastAttemptAt}}:{}} as unknown as DynamoDBDocumentClient;
   let reads=0;
   const result=await importBaseOrdersCore(db,'fixture',async()=>'fixture',async()=>{reads++;return Response.json({orders:[]});},{slowRecovery:true,eventDriven});
   assert.equal(result.ok,true);
   assert.equal(reads,!eventDriven&&age===2000?0:1);
  }
 }
});
