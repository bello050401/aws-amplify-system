import assert from 'node:assert/strict';
import {test} from 'node:test';
import {BatchGetCommand, BatchWriteCommand, DeleteCommand, GetCommand, QueryCommand, TransactWriteCommand} from '@aws-sdk/lib-dynamodb';
import {reconstructArchivedInventory} from './archiveHistory';
import {historicalPublicationItems, publishHistoricalInventory} from './historyPublication';
import {cleanAnalysisRetention} from './publication';
import {dailyKey, historyDailyKey, historyGenerationKey, historyShardKey, makeAnalysisManifest} from './publicationFormat';
import {analysisRequest, createAnalysisReader, inventoryHistoryAvailability, loadAnalysis} from './reader';
import type {AnalysisBuild} from './types';

const asOf='2026-11-05T03:00:00.000Z',day='2026-11-05',now=Date.parse('2026-12-05T03:00:00.000Z');
function builds(){
  const full={key:'immutable/full-1105',full:true,end:asOf,remote:[1,2,3].map(id=>({id,title:'チェア',quantity:'1',category:id===3?'事務所備品':'販売中',optional_attributes:{'⚫︎購入価格':'100'},deleted:false,updated_at:asOf}))};
  const archive=reconstructArchivedInventory(full,day,new Map(),new Date(now).toISOString());
  const old=reconstructArchivedInventory({...full,remote:full.remote.slice(0,2)},day,new Map(),new Date(now).toISOString());
  old.inventoryValue.version=2;old.inventoryValue.groups=old.inventoryValue.groups.filter(g=>!['hold','coordination','other'].includes(g.key));
  return {archive,old};
}
// SDK command fixtures contain different item shapes; production readers validate each shape.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row=Record<string,any>;
function fixture(){
  const items=new Map<string,Row>(),reads:string[]=[],writes:string[]=[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db={send:async(command:any):Promise<any>=>{
    const c=command.input;
    if(command instanceof GetCommand){reads.push(c.Key.id);return {Item:items.get(c.Key.id)};}
    if(command instanceof BatchGetCommand){
      const keys=c.RequestItems.snapshot.Keys;assert(keys.length<=100);reads.push(...keys.map((k:Row)=>k.id));
      return {Responses:{snapshot:keys.flatMap((k:Row)=>items.get(k.id)??[])}};
    }
    if(command instanceof TransactWriteCommand){
      assert(c.TransactItems.every((t:Row)=>t.Put.ConditionExpression==='attribute_not_exists(id)'));
      if(c.TransactItems.some((t:Row)=>items.has(t.Put.Item.id)))throw {name:'TransactionCanceledException',CancellationReasons:[{Code:'ConditionalCheckFailed'}]};
      for(const t of c.TransactItems){items.set(t.Put.Item.id,t.Put.Item);writes.push(t.Put.Item.id);}return {};
    }
    if(command instanceof QueryCommand)return {Items:[...items.values()].filter(i=>i.analysisRetentionGroup===c.ExpressionAttributeValues[':group']&&i.analysisRetainUntil<=c.ExpressionAttributeValues[':now']).slice(0,c.Limit)};
    if(command instanceof BatchWriteCommand){for(const t of c.RequestItems.snapshot){assert(t.DeleteRequest);items.delete(t.DeleteRequest.Key.id);writes.push(t.DeleteRequest.Key.id);}return {};}
    if(command instanceof DeleteCommand){items.delete(c.Key.id);writes.push(c.Key.id);return {};}
    throw Error('unexpected '+command.constructor.name);
  }};
  const reader=createAnalysisReader({authorize:async()=>true,load:r=>loadAnalysis(db,'snapshot',r,now)});
  return {items,reads,writes,db,reader};
}
const add=(f:ReturnType<typeof fixture>,b:AnalysisBuild,basis?:'current-v3')=>historicalPublicationItems(b,'test',basis).forEach(item=>f.items.set(item.id,item));

test('v3 archive atomically coexists with same-timestamp v2 and preserves legacy bytes',async()=>{
  const f=fixture(),{old,archive}=builds();add(f,old);const before=JSON.stringify([...f.items]);
  assert.equal(await publishHistoricalInventory(f.db,'snapshot',archive,'test','current-v3'),true);
  assert.equal(await publishHistoricalInventory(f.db,'snapshot',archive,'test','current-v3'),false);
  assert.equal(JSON.stringify([...f.items].filter(([id])=>!id.startsWith('analysis:h:'))),before);
  assert(f.writes.every(id=>id.startsWith('analysis:h:v3:')));
  const legacy=await f.reader.summary({target:'inventory',daily:day,generation:asOf});
  const revised=await f.reader.summary({target:'inventory',daily:day,generation:asOf,historyBasis:'current-v3'});
  assert.equal(legacy.status,'ok');assert.equal(revised.status,'ok');
  if(legacy.status==='ok'&&revised.status==='ok'){assert.equal(legacy.inventoryValue.version,2);assert.equal(legacy.inventoryValue.total,200);assert.equal(revised.inventoryValue.total,200);assert.equal(revised.metadata.asOf,asOf);}
  const live=structuredClone(archive);live.metadata.accuracy='captured-current-source';delete live.metadata.inventoryHistory;
  live.metadata.generation=live.metadata.asOf=live.inventoryValue.asOf=new Date(now).toISOString();live.metadata.coverageEnd='2026-12-05';
  const liveManifest=makeAnalysisManifest(live);f.items.set('current',{generation:live.metadata.generation,analysisManifestJson:JSON.stringify(liveManifest.manifest)});
  // Current v3 retains the existing captured namespace, independently of archive v3.
  for(const s of liveManifest.shards)f.items.set(s.id,{id:s.id,analysisShardJson:s.json});
  const current=await f.reader.summary({target:'inventory'});assert.equal(current.status,'ok');if(current.status==='ok')assert.equal(current.inventoryValue.total,200);
});

test('archive basis validates inputs, never falls back, and rejects cross-basis cursors',async()=>{
  const f=fixture(),{old,archive}=builds();add(f,old);add(f,archive,'current-v3');
  assert.equal(analysisRequest({target:'sales',daily:day,historyBasis:'current-v3'},false),null);
  assert.equal(analysisRequest({target:'inventory',historyBasis:'current-v3'},false),null);
  assert.equal(analysisRequest({target:'inventory',daily:day,historyBasis:'v4'},false),null);
  const request={target:'inventory' as const,daily:day,generation:asOf,limit:1};
  const page=await f.reader.detail(request);assert.equal(page.status,'ok');
  if(page.status==='ok')assert.equal((await f.reader.detail({...request,historyBasis:'current-v3',cursor:page.nextCursor!})).status,'error');
  const revised=await f.reader.detail({...request,historyBasis:'current-v3'});assert.equal(revised.status,'ok');
  if(revised.status==='ok'){assert(revised.nextCursor);assert.equal((await f.reader.detail({...request,historyBasis:'current-v3',cursor:revised.nextCursor!})).status,'ok');assert.equal((await f.reader.detail({...request,cursor:revised.nextCursor!})).status,'error');}
  f.items.delete(historyDailyKey(day));f.reads.length=0;
  assert.deepEqual(await loadAnalysis(f.db,'snapshot',{target:'inventory',daily:day,historyBasis:'current-v3'},now),{status:'missing'});
  assert.deepEqual(f.reads,[historyDailyKey(day)]);
  add(f,archive,'current-v3');f.items.get(historyShardKey(asOf,'inventory',0))!.analysisShardJson='[]';
  assert.equal((await f.reader.summary({target:'inventory',daily:day,historyBasis:'current-v3'})).status,'error');
  assert.equal((await f.reader.detail({...request,historyBasis:'current-v3',generation:'2026-11-05T04:00:00.000Z'})).status,'expired');
});

test('availability reports original and current-basis archive days separately within bounded reads',async()=>{
  const f=fixture(),{old,archive}=builds();add(f,old);add(f,archive,'current-v3');
  assert.deepEqual(await inventoryHistoryAvailability(f.db,'snapshot',now,3),{days:[day],comparableDays:[day],v3ArchiveDays:[day],originalDays:[day],originalComparableDays:[]});
  assert.equal(f.reads.length,180);assert(!f.reads.some(id=>id.includes(':s:')));
  f.items.get(historyDailyKey(day))!.analysisManifestJson='broken';
  assert.deepEqual((await inventoryHistoryAvailability(f.db,'snapshot',now,3)).v3ArchiveDays,[]);
  assert.deepEqual((await inventoryHistoryAvailability(f.db,'snapshot',now,3)).days,[day]);
});

test('v3 retention deletes only its expired namespace and rejects foreign shard ledgers',async()=>{
  const f=fixture(),{old,archive}=builds();add(f,old);add(f,archive,'current-v3');
  const cleanupAt=Date.parse('2027-03-05T00:00:00.000Z');
  for(const [id,item] of f.items)if(!id.startsWith('analysis:h:'))item.analysisRetainUntil=Math.floor(cleanupAt/1000)+86400;
  const before=JSON.stringify([...f.items].filter(([id])=>!id.startsWith('analysis:h:')));
  await cleanAnalysisRetention(f.db,'snapshot',cleanupAt);
  assert.equal(JSON.stringify([...f.items]),before);assert(f.writes.every(id=>id.startsWith('analysis:h:v3:')));
  add(f,archive,'current-v3');f.writes.length=0;
  f.items.get(historyGenerationKey(asOf))!.analysisShardIds=['analysis:s:'+asOf+':inventory:0'];
  await assert.rejects(()=>cleanAnalysisRetention(f.db,'snapshot',cleanupAt),/RETENTION_INVALID/);
  assert(f.items.has('analysis:s:'+asOf+':inventory:0'));assert(f.items.has(dailyKey(day)));
});
