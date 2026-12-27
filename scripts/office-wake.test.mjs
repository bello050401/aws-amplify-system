import test from 'node:test'
import assert from 'node:assert/strict'
import {cached,interval,pcResult} from './office-wake.mjs'
test('idle loop and running lease have different cadences',()=>{
 assert.equal(interval(false,true),1000)
 assert.equal(interval(true,true),15000)
 assert.equal(interval(false,false),5000)
})
test('cache only recent ready health',()=>{
 const info={state:'ready'}
 assert.equal(cached({at:1,info},15000),info)
 assert.equal(cached({at:1,info},15001),null)
 assert.equal(cached({at:1,info:{state:'auth'}},10),null)
})
test('acknowledgement, no evidence or blocked never count as success',()=>{
 for(const [answer,uiCalls] of [['受付',3],['DONE ok',0],['DONE ok',1],['BLOCKED missing',5]])
  assert.equal(pcResult({answer,uiCalls}).success,false)
 assert.deepEqual(pcResult({answer:'DONE verified',uiCalls:4}),{success:true,body:'verified'})
})
