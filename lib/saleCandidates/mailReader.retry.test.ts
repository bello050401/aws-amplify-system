import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SecretsManagerClient} from '@aws-sdk/client-secrets-manager';
import {purchaseGmailReader} from './mailReader';

const secret = {SecretString: JSON.stringify({configured:true, refreshToken:'fixture-refresh', clientId:'fixture-client', clientSecret:'fixture-secret'})};
const json = (body: unknown, status=200, headers?:HeadersInit) => new Response(JSON.stringify(body), {status, headers});
const quota = (seconds:string) => json({error:{errors:[{reason:'userRateLimitExceeded'}]}}, 429, {'Retry-After':seconds});

test('Yahoo defers the first429 with Retry-After, without extra Gmail reads', async t=>{
  t.mock.method(SecretsManagerClient.prototype, 'send', async()=>secret);
  let gmailCalls=0, authCalls=0;
  t.mock.method(globalThis, 'fetch', async(input: string | URL | Request)=>{
    const url=String(input);
    if(url==='https://oauth2.googleapis.com/token'){authCalls++;return json({access_token:'fixture-access'});}
    assert.ok(url.startsWith('https://gmail.googleapis.com/gmail/v1/users/me/messages/'));
    gmailCalls++;return quota('37');
  });
  const reader=await purchaseGmailReader({deferRateLimit:true});
  await assert.rejects(reader.read('fixture_id'), error=>{
    assert.equal((error as Error).message,'GMAIL_RATE_LIMIT');
    assert.equal((error as Error & {retryAfterMs:number}).retryAfterMs,37000);
    return true;
  });
  assert.equal(authCalls,1);assert.equal(gmailCalls,1);
});

test('existing callers retain bounded retries for short transient limits', async t=>{
  t.mock.method(SecretsManagerClient.prototype, 'send', async()=>secret);
  let gmailCalls=0;
  t.mock.method(globalThis, 'fetch', async(input: string | URL | Request)=>{
    if(String(input)==='https://oauth2.googleapis.com/token')return json({access_token:'fixture-access'});
    assert.ok(String(input).startsWith('https://gmail.googleapis.com/gmail/v1/users/me/messages?'));
    gmailCalls++;return gmailCalls<3?quota('1'):json({messages:[{id:'fixture_id'}]});
  });
  const reader=await purchaseGmailReader();
  assert.deepEqual((await reader.list('fixture')).messages,[{id:'fixture_id'}]);
  assert.equal(gmailCalls,3);
});

test('Gmail authentication denial does not enter automatic quota retry', async t=>{
  t.mock.method(SecretsManagerClient.prototype, 'send', async()=>secret);
  let gmailCalls=0;
  t.mock.method(globalThis, 'fetch', async(input: string | URL | Request)=>{
    if(String(input)==='https://oauth2.googleapis.com/token')return json({access_token:'fixture-access'});
    gmailCalls++;return json({error:{errors:[{reason:'authError'}]}},401);
  });
  const reader=await purchaseGmailReader({deferRateLimit:true});
  await assert.rejects(reader.read('fixture_id'),/GMAIL_AUTH_REQUIRED/);
  assert.equal(gmailCalls,1);
});
