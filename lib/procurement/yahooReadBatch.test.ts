import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readYahooBatch, canContinueYahooReadBudget} from './yahooReadBatch';
import {gmailRetryDelay, gmailRateLimitError, gmailCooldown, automaticGmailWait} from '../saleCandidates/gmailRetry';
const ids = Array.from({length:138}, (_,i)=>String(i));
test('138 messages, paced 500ms, seven actions and exactly one successful GET each', async()=>{
 let clock=0, actions=0; const seen:string[]=[];
 const state={index:0, events:[] as string[], unrecognized:0};
 while(state.index<ids.length){actions++;await readYahooBatch(ids,state,async id=>{seen.push(id);clock+=500;return id;}, x=>x,()=>false,clock+10000,()=>clock);}
 assert.equal(actions,7);assert.deepEqual(seen,ids);assert.deepEqual(state.events,ids);
});
test('mid-batch limit persists completed prefix and recovery never rereads completed messages',async()=>{
 const state={index:0,events:[] as string[],unrecognized:0};const seen:string[]=[];let limit=true;
 const read=async(id:string)=>{if(id==='40'&&limit){limit=false;throw gmailRateLimitError(9000);}seen.push(id);return id;};
 await readYahooBatch(ids,state,read,x=>x,()=>false,Infinity);
 await assert.rejects(readYahooBatch(ids,state,read,x=>x,()=>false,Infinity),/GMAIL_RATE_LIMIT/);
 assert.equal(state.index,40);
 while(state.index<ids.length)await readYahooBatch(ids,state,read,x=>x,()=>false,Infinity);
 assert.deepEqual(seen,ids);assert.deepEqual(state.events,ids);
});
test('partial batch survives rate limit and auth errors',async()=>{
 for(const error of [gmailRateLimitError(9000),Error('GMAIL_AUTH_REQUIRED')]){
  const state={index:0,events:[] as string[],unrecognized:0};const seen:string[]=[];
  await assert.rejects(readYahooBatch(ids,state,async id=>{if(id==='3')throw error;seen.push(id);return id;},x=>x,()=>false,Infinity));
  assert.equal(state.index,3);assert.deepEqual(state.events,['0','1','2']);
  while(state.index<ids.length)await readYahooBatch(ids,state,async id=>{seen.push(id);return id;},x=>x,()=>false,Infinity);
  assert.deepEqual(seen,ids);assert.deepEqual(state.events,ids);
  assert.equal(gmailCooldown(error,0,100),error.message==='GMAIL_RATE_LIMIT'?9100:0);
 }
});
test('Retry-After seconds/date, exponential backoff, bounded continuation',()=>{
 assert.equal(gmailRetryDelay('60',0),60000);
 assert.equal(gmailRetryDelay('Thu, 01 Jan 1970 00:01:00 GMT',0),60000);
 assert.equal(gmailRetryDelay('invalid',0),5000);
 assert.equal(gmailCooldown(gmailRateLimitError(300000),4,0),300000);
 assert.equal(gmailCooldown(gmailRateLimitError(1000),3,0),40000);
 assert.equal(automaticGmailWait(300000,0,0),false);
 assert.equal(automaticGmailWait(5000,5,0),false);
 assert.equal(automaticGmailWait(10000,2,115000),false);
 assert.equal(automaticGmailWait(5000,0,0),true);
});

test('deadline exhaustion continues only after a completed prefix advanced', async()=>{
 for(const completed of [0,3]){
  const state={index:40,events:[] as string[],unrecognized:0};
  const start=state.index;
  let failure:unknown;
  try {
   await readYahooBatch(ids,state,async id=>{
    if(Number(id)===start+completed)throw Error('GMAIL_READ_BUDGET');
    return id;
   },x=>x,()=>false,Infinity);
  } catch(error){failure=error;}
  assert.equal(state.index,start+completed);
  assert.equal(canContinueYahooReadBudget(failure,start,state.index),completed>0);
  assert.equal(canContinueYahooReadBudget(Error('GMAIL_AUTH_REQUIRED'),start,state.index),false);
 }
});
