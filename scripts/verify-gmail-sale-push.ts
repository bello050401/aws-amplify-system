import assert from 'node:assert/strict';
import {test} from 'node:test';
import {generateKeyPairSync,sign} from 'node:crypto';
import {GetCommand,PutCommand,UpdateCommand,type DynamoDBDocumentClient} from '@aws-sdk/lib-dynamodb';
import {gmailPushVerifier,verifyGmailPushToken,parseGmailPush,gmailPushImported,gmailPushRejectionReason} from '../lib/saleCandidates/gmailPush';
import {importPurchases} from '../lib/saleCandidates/importer';
import {PURCHASE_QUERY_VERSION,type PurchaseMail} from '../lib/saleCandidates/mailParser';
import {renewGmailWatch} from '../lib/saleCandidates/gmailWatch';
import {baseSenderAuthenticated} from '../lib/saleCandidates/mailAuthentication';
import {gmailPushAlreadyCovered,recordGmailPushSuccess} from '../lib/saleCandidates/gmailPushStatus';
const config={audience:'https://example.invalid/api/sale-candidates/gmail-push',serviceAccount:'push@example.iam.gserviceaccount.com',subscription:'projects/example/subscriptions/push',mailbox:'mail@example.invalid'};
test('signed Google JWT requires signature, issuer, expiry, audience and verified exact service account',async()=>{
 const pair=generateKeyPairSync('rsa',{modulusLength:2048});
 gmailPushVerifier(config).cacheJwks({keys:[{...pair.publicKey.export({format:'jwk'}),kty:'RSA',kid:'test',use:'sig',alg:'RS256'}]},'https://accounts.google.com');
 const jwt=(patch:Record<string,unknown>={},key=pair.privateKey)=>{const body=[{alg:'RS256',kid:'test'},{iss:'https://accounts.google.com',aud:config.audience,sub:'123',exp:Math.floor(Date.now()/1000)+60,email:config.serviceAccount,email_verified:true,...patch}].map(x=>Buffer.from(JSON.stringify(x)).toString('base64url')).join('.');return body+'.'+sign('RSA-SHA256',Buffer.from(body),key).toString('base64url');};
 await verifyGmailPushToken(jwt(),config);
 for(const patch of [{aud:'wrong'},{iss:'https://evil.invalid'},{exp:1},{email:'wrong'},{email_verified:false}])await assert.rejects(()=>verifyGmailPushToken(jwt(patch),config));
 await assert.rejects(()=>verifyGmailPushToken(jwt({},generateKeyPairSync('rsa',{modulusLength:2048}).privateKey),config));
});
test('push envelope rejects wrong mailbox/subscription and only acknowledges complete import',()=>{
 const envelope=(value:unknown)=>({subscription:config.subscription,message:{messageId:'1',data:Buffer.from(JSON.stringify(value)).toString('base64')}});
 assert.equal(parseGmailPush(envelope({emailAddress:config.mailbox,historyId:'123'}),config).historyId,'123');
 const urlEnvelope=envelope({emailAddress:config.mailbox,historyId:'123'});urlEnvelope.message.data=Buffer.from(JSON.stringify({emailAddress:config.mailbox,historyId:'123',extra:'\uffff'})).toString('base64url');assert.match(urlEnvelope.message.data,/[-_]/);assert.equal(parseGmailPush(urlEnvelope,config).historyId,'123');
 for(const value of [{emailAddress:'other',historyId:'123'},{emailAddress:config.mailbox,historyId:'1'.repeat(33)}])assert.throws(()=>parseGmailPush(envelope(value),config));
 assert.throws(()=>parseGmailPush({...envelope({}),subscription:'other'},config));
 assert.equal(gmailPushImported({ok:true,complete:true}),true);
 for(const value of [{ok:false},{ok:true,busy:true},{ok:true,skipped:true},{ok:true,complete:false},{ok:true,complete:true,base:{ok:true,more:true}},{ok:true,complete:true,base:{ok:false}}])assert.equal(gmailPushImported(value),false);
});
test('actual numeric Gmail history IDs canonicalize safely; strings retain exact precision and malformed envelopes have fixed reasons',()=>{
 const envelope=(historyId:unknown)=>({subscription:config.subscription,message:{messageId:'live-style',data:Buffer.from(JSON.stringify({emailAddress:config.mailbox,historyId})).toString('base64')}});
 for(const id of [123,Number.MAX_SAFE_INTEGER])assert.equal(parseGmailPush(envelope(id),config).historyId,String(id));
 for(const id of ['123','9007199254740993','1'.repeat(32)])assert.equal(parseGmailPush(envelope(id),config).historyId,id);
 assert.equal(parseGmailPush(envelope('000123'),config).historyId,'123');
 for(const id of [0,-1,1.5,Number.MAX_SAFE_INTEGER+1,null,{},[],true,'0','-1','1.5','1e3'])assert.throws(()=>parseGmailPush(envelope(id),config),/PUSH_HISTORY_ID/);
 const legacy=envelope(123) as any;legacy.message.message_id=legacy.message.messageId;delete legacy.message.messageId;assert.equal(parseGmailPush(legacy,config).historyId,'123');legacy.message.messageId='conflict';assert.throws(()=>parseGmailPush(legacy,config),/PUSH_MESSAGE_ID/);
 for(const data of ['a','%%%%','a'.repeat(4097),'e30=private','Zh=='])assert.throws(()=>parseGmailPush({...envelope(123),message:{messageId:'x',data}},config),/PUSH_DATA_ENCODING/);
 assert.equal(gmailPushRejectionReason(Error('PUSH_HISTORY_ID')),'PUSH_HISTORY_ID');assert.equal(gmailPushRejectionReason(Error('PRIVATE payload bearer secret')),'PUSH_FORMAT');assert.equal(gmailPushRejectionReason('PRIVATE mailbox'),'PUSH_FORMAT');
});
function memory(){const rows=new Map<string,any>(),calls:any[]=[];const db={send:async(command:any)=>{const i=command.input,key=i.Key?.id||i.Item?.id,v=i.ExpressionAttributeValues||{};calls.push(command);if(command instanceof GetCommand)return {Item:structuredClone(rows.get(key))};if(command instanceof PutCommand){rows.set(key,structuredClone(i.Item));return {};}
 if(command instanceof UpdateCommand){const old=rows.get(key)||{};if(i.ConditionExpression?.includes('attribute_not_exists(expiresAt)')&&old.expiresAt>=v[':now'])throw Object.assign(Error(),{name:'ConditionalCheckFailedException'});if(i.ConditionExpression?.includes('acknowledgedHistory')&&old.acknowledgedHistory>=v[':history'])throw Object.assign(Error(),{name:'ConditionalCheckFailedException'});if(i.ConditionExpression?.includes('renewAfter')&&(old.leaseUntil>=v[':now']||old.renewAfter>=v[':now']))throw Object.assign(Error(),{name:'ConditionalCheckFailedException'});if(i.ConditionExpression==='ownerId=:owner'&&old.ownerId!==v[':owner'])throw Error('OWNER');let row={...old};for(const [field,param] of i.UpdateExpression.slice(4).split(',').map((s:string)=>s.trim().split('=')))row[field]=v[param];rows.set(key,row);return {};}
 throw Error('Unexpected '+command.constructor.name);}} as unknown as DynamoDBDocumentClient;return {rows,calls,db};}
const unrelated:PurchaseMail={gmailId:'x',from:'other',subject:'other',receivedAt:new Date().toISOString()};
test('event import bypasses throttle; lock precedes cursor; busy/failure retries and older scan requires fresh pass',async()=>{
 const m=memory();m.rows.set('IMPORT_STATUS',{queryVersion:PURCHASE_QUERY_VERSION,lastAttemptAt:new Date().toISOString(),nextPage:'older',scanEventHistoryId:'100'});
 let pages:string[]=[];const reader=async()=>({list:async(_q:string,page?:string)=>{pages.push(page||'fresh');return {messages:[]};},read:async()=>unrelated});
 const first=await importPurchases(m.db,'T',reader,{eventDriven:true,historyId:'101'});assert.equal(first.complete,false);assert.deepEqual(pages,['older']);assert.ok(m.calls[0] instanceof UpdateCommand);assert.ok(m.calls[1] instanceof GetCommand);
 const second=await importPurchases(m.db,'T',reader,{eventDriven:true,historyId:'101'});assert.equal(second.complete,true);assert.deepEqual(pages,['older','fresh']);
 m.rows.set('IMPORT_LOCK',{ownerId:'other',expiresAt:Date.now()+60000});assert.equal((await importPurchases(m.db,'T',reader,{eventDriven:true,historyId:'102'})).busy,true);
 m.rows.delete('IMPORT_LOCK');assert.equal((await importPurchases(m.db,'T',async()=>{throw Error('GMAIL_UNAVAILABLE');},{eventDriven:true,historyId:'102'})).ok,false);
});
test('authenticated recognized BASE mail persists wake before receipt and never creates a mail-derived order',async()=>{
 assert.equal(baseSenderAuthenticated([{name:'Authentication-Results',value:'mx.google.com; dmarc=pass header.from=thebase.in'}]),true);
 assert.equal(baseSenderAuthenticated([{name:'Authentication-Results',value:'mx.google.com; dmarc=pass header.from=thebase.in.evil'}]),false);
 const base={...unrelated,from:'noreply@thebase.in',subject:'商品購入通知：商品が購入されました',authenticatedBaseSender:true,text:'ご注文内容\n注文ID : example\n商品名 : Table\n価格 : 100円\n個数 : 1個'};
 for(const authenticated of [true,false]){const m=memory();await importPurchases(m.db,'T',async()=>({list:async()=>({messages:[{id:'x'}]}),read:async()=>({...base,authenticatedBaseSender:authenticated})}),{eventDriven:true,historyId:'1'});assert.equal(m.rows.has('BASE_MAIL_WAKE'),authenticated);assert.equal([...m.rows.values()].filter(x=>x.channel==='BASE').length,0);if(authenticated)assert.ok(m.calls.findIndex(c=>c.input.Key?.id==='BASE_MAIL_WAKE')<m.calls.findIndex(c=>c.input.Item?.id?.startsWith('MAIL:')));}
});
test('watch renews once daily, failed calls unlock, never writes importer cursor',async()=>{
 const m=memory();let calls=0;const factory=async()=>({watch:async()=>{calls++;return {historyId:'999',expiration:String(Date.now()+7*86400000)};}});
 await renewGmailWatch(m.db,'T','projects/example/topics/mail',config.mailbox,factory);await renewGmailWatch(m.db,'T','projects/example/topics/mail',config.mailbox,factory);assert.equal(calls,1);assert.equal(m.rows.has('IMPORT_STATUS'),false);
 const failed=memory();await assert.rejects(()=>renewGmailWatch(failed.db,'T','projects/example/topics/mail',config.mailbox,async()=>({watch:async()=>{throw Error('remote');}})));assert.equal(failed.rows.get('GMAIL_WATCH_STATUS').leaseUntil,0);
});
test('successful push high-water skips duplicates/out-of-order and never regresses under concurrent updates',async()=>{
 const m=memory();assert.equal(await gmailPushAlreadyCovered(m.db,'T','99'),false);
 await recordGmailPushSuccess(m.db,'T','9');assert.equal(await gmailPushAlreadyCovered(m.db,'T','10'),false);
 await recordGmailPushSuccess(m.db,'T','99');assert.equal(await gmailPushAlreadyCovered(m.db,'T','100'),false);
 await recordGmailPushSuccess(m.db,'T','100');const first=m.rows.get('GMAIL_PUSH_STATUS');assert.equal(first.historyId,'100');assert.ok(first.lastSuccessfulPushAt);
 for(const id of ['9','99','100'])assert.equal(await gmailPushAlreadyCovered(m.db,'T',id),true);
 assert.equal(await gmailPushAlreadyCovered(m.db,'T','101'),false);
 await Promise.all([recordGmailPushSuccess(m.db,'T','102'),recordGmailPushSuccess(m.db,'T','101'),recordGmailPushSuccess(m.db,'T','99')]);assert.equal(m.rows.get('GMAIL_PUSH_STATUS').historyId,'102');
});
test('healthy push recovery slows only complete recent mail scans and preserves partial/error/future recovery',async()=>{
 for(const scenario of ['complete','partial','error','future','push']){const m=memory();m.rows.set('IMPORT_STATUS',{queryVersion:PURCHASE_QUERY_VERSION,lastCompletedAt:new Date(Date.now()+(scenario==='future'?3600000:-3600000/3)).toISOString(),...(scenario==='partial'?{scanQuery:'old',nextPage:'next'}:{}),...(scenario==='error'?{error:'GMAIL_UNAVAILABLE'}:{})});let reads=0;const result=await importPurchases(m.db,'T',async()=>({list:async()=>{reads++;return {messages:[]};},read:async()=>unrelated}),{slowRecovery:true,eventDriven:scenario==='push',historyId:'100'});assert.equal(!!result.skipped,scenario==='complete',scenario);assert.equal(reads,scenario==='complete'?0:1,scenario);}
});
