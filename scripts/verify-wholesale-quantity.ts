import assert from 'node:assert/strict';
import test from 'node:test';
import {wholesaleQuantityWrites,runPersistedWholesaleQuantity,processWholesaleQuantityQueue} from '../lib/listing/wholesaleQuantityQueue';
import type {WholesaleQuantityJob} from '../lib/listing/wholesaleQuantityCore';
const makeJob=(state:WholesaleQuantityJob['state'],targetState:WholesaleQuantityJob['targets'][number]['state']):WholesaleQuantityJob=>({id:'WHOLESALE_QUANTITY:old',inventoryId:'parent',splitInventoryId:'child',inventoryVersion:'old-version',quantity:2,actor:'owner',targets:[{channel:'BASE',productId:'product',listingId:'123',quantity:2,beforeQuantity:3,price:1000,state:targetState,before:{quantity:3}}],bindingChecks:[],state,revision:7,nextAt:0,createdAt:'old',updatedAt:'old'});
test('retired enqueue refuses new EC jobs regardless of active channels or old proof',()=>{
 const input={result:{sourceId:'parent',splitId:'child',remainingQuantity:2,splitQuantity:1,updatedAt:'v2'},source:{quantity:3},products:[{productId:'product',title:'fixture',imageUrl:null,quantity:3,price:1000,inventoryMarker:'parent',channels:{BASE:{state:'ACTIVE' as const,listingId:'base',listingUrl:null},MERCARI_SHOPS:{state:'ACTIVE' as const,listingId:'mercari',listingUrl:null},YAHOO:{state:'ACTIVE' as const,listingId:'yahoo',listingUrl:null}}}],bindingChecks:[],actor:'owner',mutationId:'mutation',mercariProofs:{}};assert.throws(()=>wholesaleQuantityWrites(input),/受け付けていません/);
});
test('old active, attention and completed jobs remain unchanged and never resume or reconcile',async()=>{
 for(const state of ['WHOLESALE_QUANTITY_ACTIVE','WHOLESALE_QUANTITY_ATTENTION','WHOLESALE_QUANTITY_DONE'] as const)for(const target of ['QUEUED','SENDING','ATTENTION','DONE'] as const)for(const reconcile of [false,true]){
 const job=makeJob(state,target),before=structuredClone(job);await assert.rejects(runPersistedWholesaleQuantity(job,reconcile),/停止しています/);assert.deepEqual(job,before);
 }
});
test('scheduled wholesale drain performs no reads, writes or retries before or after deadline',async()=>{assert.equal(await processWholesaleQuantityQueue(0),0);assert.equal(await processWholesaleQuantityQueue(Date.now()+60000),0);});
