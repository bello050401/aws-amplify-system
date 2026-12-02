const {build}=require('esbuild'),vm=require('node:vm'),assert=require('node:assert/strict');
(async()=>{
 const logs=[],invocations=[];
 const env={GMAIL_PUSH_AUDIENCE:'https://example.invalid/api/sale-candidates/gmail-push',GMAIL_PUSH_SERVICE_ACCOUNT:'push@example.iam.gserviceaccount.com',GMAIL_PUSH_SUBSCRIPTION:'projects/example/subscriptions/push',GMAIL_PUSH_MAILBOX:'mail@example.invalid'};
 let authenticated=true;
 const ports={
  '@aws-sdk/client-lambda':{InvokeCommand:class{constructor(input){this.input=input;}},LambdaClient:class{async send(command){invocations.push(JSON.parse(Buffer.from(command.input.Payload).toString()));return {Payload:Buffer.from(JSON.stringify({ok:true,complete:true}))};}}},
  '@/lib/saleCandidates/store':{candidateConfig:()=>({functionName:'private-importer'})},
  'aws-jwt-verify':{JwtVerifier:{create:()=>({verify:async()=>{if(!authenticated)throw Error('PRIVATE token failure');return {email:env.GMAIL_PUSH_SERVICE_ACCOUNT,email_verified:true};}})}}
 };
 const result=await build({entryPoints:['app/api/sale-candidates/gmail-push/route.ts'],bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'ports',setup(b){b.onResolve({filter:/.*/},a=>a.path in ports?{path:a.path,external:true}:undefined);}}]});
 const module={exports:{}};vm.runInNewContext(result.outputFiles[0].text,{module,exports:module.exports,require:k=>{if(k in ports)return ports[k];return require(k);},process:{env},Response,Buffer,AbortSignal,console:{warn:line=>logs.push(JSON.parse(line))}});
 const envelope=historyId=>JSON.stringify({subscription:env.GMAIL_PUSH_SUBSCRIPTION,message:{messageId:'real-shape',data:Buffer.from(JSON.stringify({emailAddress:env.GMAIL_PUSH_MAILBOX,historyId})).toString('base64')}});
 const send=(body,headers={})=>module.exports.POST(new Request(env.GMAIL_PUSH_AUDIENCE,{method:'POST',headers:{authorization:'Bearer fixture.token.signature',...headers},body}));
 assert.equal((await send(envelope(123456789))).status,204);assert.equal(invocations.at(-1).historyId,'123456789');
 assert.equal((await send(envelope('9007199254740993'))).status,204);assert.equal(invocations.at(-1).historyId,'9007199254740993');
 assert.equal((await send(envelope(Number.MAX_SAFE_INTEGER+1))).status,400);assert.equal(logs.at(-1).reason,'PUSH_HISTORY_ID');
 const wrong=JSON.parse(envelope(123));wrong.subscription='PRIVATE wrong subscription';assert.equal((await send(JSON.stringify(wrong))).status,400);assert.equal(logs.at(-1).reason,'PUSH_SUBSCRIPTION');
 const mailbox=JSON.parse(envelope(123));mailbox.message.data=Buffer.from(JSON.stringify({emailAddress:'PRIVATE wrong mailbox',historyId:123})).toString('base64');assert.equal((await send(JSON.stringify(mailbox))).status,400);assert.equal(logs.at(-1).reason,'PUSH_MAILBOX');
 assert.equal((await send('PRIVATE invalid JSON')).status,400);assert.equal(logs.at(-1).reason,'PUSH_BODY_JSON');
 assert.equal((await send('x'.repeat(8193))).status,413);assert.equal(logs.at(-1).reason,'PUSH_BODY_LIMIT');
 const before=logs.length;authenticated=false;assert.equal((await send(envelope(123))).status,401);assert.equal(logs.length,before);assert.equal(invocations.length,2);
 for(const log of logs){assert.deepEqual(Object.keys(log).sort(),['event','reason']);assert.equal(log.event,'GMAIL_PUSH_REJECTED');assert.match(log.reason,/^PUSH_[A-Z_]+$/);assert.ok(!JSON.stringify(log).includes('PRIVATE'));assert.ok(!JSON.stringify(log).includes(env.GMAIL_PUSH_MAILBOX));}
 console.log('PASS: real numeric and exact string IDs reach importer; unsafe/mismatched/oversized/invalid requests reject with fixed reason-only diagnostics; failed OIDC never invokes');
})().catch(error=>{console.error(error);process.exitCode=1;});
