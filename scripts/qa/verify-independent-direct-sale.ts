import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture} from './verify-unlisted-sale-server';
import {desktopJobId} from '../../lib/saleCandidates/desktopJobModel';
const owner='b'.repeat(64);
async function oldSale(){
 const f=await fixture();f.request.withoutEconveniListing=false;f.request.externalProductId='';f.request.salePrice=36000;
 f.put('Candidates/AUTOMATION_STOCK_LOCK:'+f.id,{id:'AUTOMATION_STOCK_LOCK:'+f.id,candidateId:owner,saleStarted:true});
 f.put('Candidates/'+owner,{id:owner,state:'DONE',updatedAt:f.at,result:{sourceId:f.id,soldId:'old-sold',soldQuantity:1,remainingQuantity:3,updatedAt:f.at}});
 f.put('Candidates/AUTO:'+owner,{id:'AUTO:'+owner,state:'SALE_AUTO_ATTENTION',version:'old-auto',updatedAt:f.at});
 f.put('EC/SALE_EC#'+owner,{pk:'SALE_EC#'+owner,candidateId:owner,sourceId:f.id,sourceVersion:f.at,state:'REVIEW',token:'old-plan',updatedAt:f.at,rows:[{channel:'MERCARI_SHOPS',operation:'STOCK',state:'READY',externalId:'old-listing'},{channel:'BASE',operation:'STOCK',state:'READY',externalId:'old-base',adjustment:{inventoryId:f.id,candidateId:owner,channel:'BASE'}}]});
 f.put('EC/ECONVENI#SALE_ADJUST#'+f.id+'#'+owner+'#BASE',{pk:'ECONVENI#SALE_ADJUST#'+f.id+'#'+owner+'#BASE',revision:2,done:['EDIT']});
 return f;
}
test('ordinary direct 1/3 with empty ID commits remaining2 and preserves every old receipt/lock',async()=>{
 const f=await oldSale(),old=[...f.rows()].filter(([key])=>key.startsWith('Candidates/')||key.startsWith('EC/')).map(([k,v])=>[k,structuredClone(v)] as const);
 f.state.lost=true;const out=await f.run();assert.equal(out.ok,true);assert.equal(out.result.remainingQuantity,2);assert.equal(out.result.withoutEconveniListing,undefined);assert.equal(f.get('Inventory/'+f.id).quantity,2);assert.equal(f.get('Inventory/'+out.result.soldId).externalProductId,'');assert.equal(f.get('Inventory/'+out.result.soldId).salePrice,36000);
 for(const [key,row] of old)assert.deepEqual(f.get(key),row);assert.equal(f.state.external,0);assert.deepEqual(await f.run(),out);assert.equal(f.state.transactions,1);
});
test('new DIRECT candidate commits independently without stealing old owner; DONE retry returns same result',async()=>{
 const f=await oldSale();f.candidate('DIRECT','DIRECT');const out=await f.run();assert.equal(out.ok,true);assert.equal(f.get('Candidates/'+f.candidateId).state,'DONE');assert.equal(f.get('Candidates/AUTOMATION_STOCK_LOCK:'+f.id).candidateId,owner);assert.deepEqual(await f.run(),out);assert.equal(f.state.transactions,1);
});
test('a later direct trade after prior manual reduction is admissible without replaying old trade',async()=>{
 const f=await oldSale();f.put('Inventory/'+f.id,{...f.get('Inventory/'+f.id),quantity:2});const out=await f.run();assert.equal(out.ok,true);assert.equal(out.result.remainingQuantity,1);assert.equal(f.state.transactions,1);
});
test('deferred, uncommitted, increased stock, executing/unknown plan and pending desktop stay blocked',async()=>{
 for(const kind of ['deferred','pending','increase','executing','unknown','desktop','adjustment']){
  const f=await oldSale();
  if(kind==='deferred')f.put('Candidates/'+owner,{...f.get('Candidates/'+owner),result:{...f.get('Candidates/'+owner).result,quantityDeferred:true}});
  if(kind==='pending')f.put('Candidates/'+owner,{...f.get('Candidates/'+owner),state:'PENDING'});
  if(kind==='increase')f.put('Inventory/'+f.id,{...f.get('Inventory/'+f.id),quantity:4});
  if(kind==='executing')f.put('EC/SALE_EC#'+owner,{...f.get('EC/SALE_EC#'+owner),state:'EXECUTING'});
  if(kind==='unknown')f.put('EC/SALE_EC#'+owner,{...f.get('EC/SALE_EC#'+owner),rows:[{state:'VERIFY_REQUIRED'}]});
  if(kind==='desktop')f.put('EC/SALE_DESKTOP#'+desktopJobId({purpose:'STOCK',candidateId:owner,externalId:'old-listing'}),{state:'WAITING',version:'desktop1'});
  if(kind==='adjustment')f.put('EC/ECONVENI#SALE_ADJUST#'+f.id+'#'+owner+'#BASE',{revision:3,done:['EDIT'],pending:'STOCK'});
  const out=await f.run();assert.equal(out.code,'CONFLICT',kind);assert.equal(f.state.transactions,0);assert.equal(f.state.external,0);
 }
});
test('old EC lease/receipt or owner changing after admission prevents the direct commit atomically',async()=>{
 for(const kind of ['plan','lock','desktop']){const f=await oldSale();f.state.beforeCommit=()=>{
  if(kind==='plan')f.put('EC/SALE_EC#'+owner,{...f.get('EC/SALE_EC#'+owner),state:'EXECUTING'});
  if(kind==='lock')f.put('Candidates/AUTOMATION_STOCK_LOCK:'+f.id,{candidateId:'another',saleStarted:true});
  if(kind==='desktop')f.put('EC/SALE_DESKTOP#'+desktopJobId({purpose:'STOCK',candidateId:owner,externalId:'old-listing'}),{pk:'SALE_DESKTOP#'+desktopJobId({purpose:'STOCK',candidateId:owner,externalId:'old-listing'}),state:'WRITE_STARTED',version:'new'});
 };assert.equal((await f.run()).code,'CONFLICT',kind);assert.equal(f.state.transactions,0);assert.equal(f.get('Inventory/'+f.id).quantity,3);}
});

test('own pending DIRECT lock from an earlier failed check releases only in the successful sale commit',async()=>{const f=await fixture();f.request.withoutEconveniListing=false;f.request.externalProductId='';f.candidate('DIRECT','DIRECT');f.put('Candidates/AUTOMATION_STOCK_LOCK:'+f.id,{id:'AUTOMATION_STOCK_LOCK:'+f.id,candidateId:f.candidateId,saleStarted:false});const out=await f.run();assert.equal(out.ok,true);assert.equal(f.get('Candidates/AUTOMATION_STOCK_LOCK:'+f.id).candidateId,undefined);assert.equal(f.get('Candidates/'+f.candidateId).state,'DONE');assert.equal(f.state.external,0);});

test('global eConveni or old Yahoo send claiming after admission prevents inventory commit',async()=>{for(const table of ['EC','OLD']){const f=await oldSale();f.state.beforeCommit=()=>f.put(table+'/'+(table==='EC'?'ECONVENI#ACCOUNT':'ACCOUNT'),{pk:table==='EC'?'ECONVENI#ACCOUNT':'ACCOUNT',leaseUntil:Date.now()+60000});assert.equal((await f.run()).code,'CONFLICT');assert.equal(f.state.transactions,0);assert.equal(f.get('Inventory/'+f.id).quantity,3);assert.equal(f.state.external,0);}});
