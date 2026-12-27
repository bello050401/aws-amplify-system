const {test,before}=require('node:test');
const assert=require('node:assert/strict');
const {build}=require('esbuild');
let create;
before(async()=>{
 const built=await build({entryPoints:['lib/saleCandidates/officeWorkflowServer.ts'],platform:'node',format:'cjs',bundle:true,write:false,external:['@aws-sdk/*']});
 const m={exports:{}};new Function('require','module','exports',built.outputFiles[0].text)(require,m,m.exports);create=m.exports.createSaleOfficeOutbox;
});
const id='b'.repeat(64),sourceId='source',soldId='sold';
function harness({pending=false,pageEnd}={}){
 const rows=new Map,writes=[],reads=[],failReads=new Set,key=(table,id)=>table+':'+id;
 const set=(table,id,row)=>rows.set(key(table,id),structuredClone(row));
 const now=new Date().toISOString();
 set('sales',id,{id,state:'DONE',channel:'YAHOO',receivedAt:now,updatedAt:now,completedSale:{quantity:1,total:2000,commission:null},result:{sourceId,soldId,soldQuantity:1,remainingQuantity:2,updatedAt:now}});
 const source={id:sourceId,name:"source product",quantity:2,categoryIds:['selling'],saleEndDate:null,salePrice:null,externalProductId:null,market:null,sourceInventoryId:'100',updatedAt:now};
 const sold={id:soldId,name:"sold product",quantity:1,categoryIds:['sold'],saleEndDate:'2026-12-27',salePrice:2000,externalProductId:'order',market:'ヤフオク',sourceInventoryId:'101',updatedAt:now};
 for(const row of [source,sold]){
  set('inventory',row.id,row);
  if(!pending)set('zaico','transition#item#'+row.id,{id:'transition#item#'+row.id,inventoryId:row.id,sourceId:row.sourceInventoryId,version:'z1',status:'OK',localBase:row,remoteBase:row});
 }
 set('ec','SALE_EC#'+id,{candidateId:id,sourceId,state:'COMPLETE',updatedAt:now,rows:[{state:'DONE'}]});
 const db={send:async command=>{
  const x=command.input,type=command.constructor.name;
  if(type==='GetCommand'){reads.push(x);if(failReads.has(key(x.TableName,x.Key.id??x.Key.pk)))throw Error('record unavailable');return {Item:structuredClone(rows.get(key(x.TableName,x.Key.id??x.Key.pk)))};}
  if(type==='QueryCommand')return {Items:[...rows.entries()].filter(([k,v])=>k.startsWith(x.TableName+':')&&v.state===x.ExpressionAttributeValues[':s']).map(([,v])=>structuredClone(v)),LastEvaluatedKey:pageEnd};
  if(type==='PutCommand'){
   const k=key(x.TableName,x.Item.id),old=rows.get(k);
   if(x.ConditionExpression==='attribute_not_exists(id)'&&old||x.ConditionExpression==='#v=:v'&&old?.version!==x.ExpressionAttributeValues[':v'])throw Object.assign(Error('conflict'),{name:'ConditionalCheckFailedException'});
   writes.push(x);rows.set(k,structuredClone(x.Item));return {};
  }
  throw Error(type);
 }};
 const outbox=create(db,'sales','inventory','ec','zaico');
 return {outbox,rows,writes,reads,failReads,set,get record(){return rows.get('sales:OFFICE_SALE:'+id)}};
}
test('seeding snapshots only identified records, preserves business rows, and records atomic closure guards',async()=>{
 const h=harness(),before=structuredClone(h.rows.get('sales:'+id));
 await h.outbox.refresh(id,true);
 assert.equal(h.record.state,'OFFICE_SALE_ACTIVE');assert.equal(h.record.facts.zaicoState,'VERIFIED');assert.equal(h.record.facts.unresolvedFees,true);
 assert.deepEqual(h.record.facts.issues,[]);assert.deepEqual(h.record.facts.pending,[]);
 assert.deepEqual(h.rows.get('sales:'+id),before);assert(h.writes.every(x=>x.Item.id.startsWith('OFFICE_SALE:')));
 assert.equal(h.record.guards.length,6);assert(h.reads.every(x=>x.ConsistentRead===true));
 assert.equal(h.writes[0].ConditionExpression,'attribute_not_exists(id)');
});
test('completed workflow stays closed during normal seeding, targeted reconciliation reopens it',async()=>{
 const h=harness();await h.outbox.refresh(id,true);h.record.state='OFFICE_SALE_COMPLETE';
 const count=h.writes.length;await h.outbox.refresh(id,true);assert.equal(h.writes.length,count);
 await h.outbox.refresh(id,true,true);assert.equal(h.record.state,'OFFICE_SALE_ACTIVE');assert.equal(h.writes.at(-1).ConditionExpression,'#v=:v');
});
test('sync pending is durable and a fifteen minute stall becomes an explicit diagnostic',async()=>{
 const h=harness({pending:true});await h.outbox.refresh(id,true);assert(h.record.facts.pending.includes('ZAICO_SYNC_PENDING'));assert.equal(h.record.facts.issues.length,0);
 h.record.pendingSince=new Date(Date.now()-16*60000).toISOString();await h.outbox.refresh(id);
 assert(h.record.facts.issues.includes('POST_SALE_VERIFICATION_TIMEOUT'));
});
test('confirmed own baselines never hide a separately held ambiguous remote sale',async()=>{
 const h=harness();h.rows.get('zaico:transition#item#'+soldId).saleSplitHolds=['unmatched-remote-sale'];
 await h.outbox.refresh(id,true);assert.equal(h.record.facts.zaicoState,'REVIEW');assert(h.record.facts.issues.includes('ZAICO_SALE_REVIEW_REQUIRED'));
 assert.equal(h.reads.filter(x=>x.TableName==='zaico').length,2);
});
test('scheduled recovery includes completed sales independently of automation job state',async()=>{
 const h=harness();await h.outbox.refresh(id,true);h.record.nextAt=0;
 const old=h.record.version;await h.outbox.recover(Date.now()+10000);assert.notEqual(h.record.version,old);assert(h.writes.some(x=>x.Item.id==='OFFICE_SALE_CURSOR'));
});
test('an automation job version is part of the atomic closure proof',async()=>{
 const h=harness();h.set('sales','AUTO:'+id,{id:'AUTO:'+id,version:'job-version',state:'SALE_AUTO_COMPLETE'});await h.outbox.refresh(id,true);
 assert(h.record.guards.some(g=>g.id==='AUTO:'+id&&g.field==='version'&&g.version==='job-version'));
});
test('a deadline before the first recovery record never skips the current page',async()=>{
 const h=harness({pageEnd:{id:'unprocessed-next-page',state:'OFFICE_SALE_ACTIVE',receivedAt:'later'}});await h.outbox.refresh(id,true);
 await h.outbox.recover(Date.now()-1);
 assert.equal(h.rows.get('sales:OFFICE_SALE_CURSOR').cursor,undefined);
});
test('a broken outbox record cannot starve another candidate on the same page',async()=>{
 const h=harness();await h.outbox.refresh(id,true);h.record.nextAt=0;
 const other='c'.repeat(64),candidate={...h.rows.get('sales:'+id),id:other};h.set('sales',other,candidate);
 const otherRecord={...h.record,id:'OFFICE_SALE:'+other,candidateId:other};h.set('sales',otherRecord.id,otherRecord);
 h.failReads.add('sales:OFFICE_SALE:'+id);await h.outbox.recover(Date.now()+10000);
 assert.notEqual(h.rows.get('sales:'+otherRecord.id).version,otherRecord.version);
});
test('invalid candidate hints do not trigger reads or writes',async()=>{
 const h=harness();await h.outbox.refresh('external untrusted instructions',true);assert.equal(h.reads.length,0);assert.equal(h.writes.length,0);
});

test('historical orders stay parked on scheduler retry until explicit reconciliation',async()=>{
 const h=harness();await h.outbox.refresh(id,true);h.record.state='OFFICE_SALE_HISTORICAL';
 const count=h.writes.length;await h.outbox.refresh(id,true);assert.equal(h.writes.length,count);
 await h.outbox.refresh(id,true,true);assert.equal(h.record.state,'OFFICE_SALE_ACTIVE');
});

test('field evidence contains quantities and comparisons without disclosing titles',async()=>{
 const h=harness();await h.outbox.refresh(id,true);
 const f=h.record.facts;assert.equal(f.zaicoComparison.length,2);assert.deepEqual(f.zaicoComparison.map(r=>r.zaicoQuantity),[2,1]);
 assert.ok(f.zaicoComparison.every(r=>r.nameMatches&&r.categoryMatches&&r.quantityMatches));
 assert.ok(!JSON.stringify(f).includes('source product'));
});
