const es=require('esbuild'),assert=require('node:assert/strict');
const {DynamoDBDocumentClient}=require('@aws-sdk/lib-dynamodb'),{SQSClient}=require('@aws-sdk/client-sqs'),{CognitoIdentityProviderClient}=require('@aws-sdk/client-cognito-identity-provider');
Object.assign(process.env,{INVENTORY_TABLE_NAME:'inventory',INQUIRY_TABLE:'office',QUEUE_URL:'none',OFFICE_AI_ENABLED:'false'});
let user=global.user={role:'ADMIN',owner:'owner'},records=new Map,queue=[];
CognitoIdentityProviderClient.prototype.send=async c=>({Enabled:true,UserAttributes:[{Name:'sub',Value:c.input.Username}],Groups:[{GroupName:c.input.Username===user.owner?user.role:'ADMIN'}]});
SQSClient.prototype.send=async c=>queue.push(JSON.parse(c.input.MessageBody).id);
const key=x=>x.pk+' '+x.sk;
DynamoDBDocumentClient.prototype.send=async c=>{
 const x=c.input;
 if(x.TableName==='inventory')return {Item:{id:x.Key.id,name:'検証用チェア',quantity:1}};
 if(x.Key)return {Item:structuredClone(records.get(key(x.Key)))};
 if(x.KeyConditionExpression)return {Items:[...records.values()].filter(y=>y.pk===x.ExpressionAttributeValues[':pk'])};
 if(global.conflicts?.length){
 global.tokens.push(x.ClientRequestToken);
 throw Object.assign(new Error('collision'),{name:'TransactionCanceledException',CancellationReasons:[{Code:global.conflicts.shift()}]});
 }
 if(global.tokens)global.tokens.push(x.ClientRequestToken);const seen=new Set;
 for(const item of x.TransactItems){
 const z=Object.values(item)[0],k=key(z.Key||z.Item);assert(!seen.has(k),k);seen.add(k);
 if(item.Put)records.set(k,structuredClone(z.Item));
 if(item.Update&&z.Key.pk==='OFFICE#BELLO#calls'){
  assert.equal(z.ConditionExpression,undefined);assert.equal(z.UpdateExpression,'ADD #data :one');
  records.set(k,{...z.Key,data:(records.get(k)?.data??0)+z.ExpressionAttributeValues[':one']})
 }
 if(item.Delete)records.delete(k);
 }
 return {};
};
(async()=>{
 await es.build({stdin:{contents:"export {tx} from './lib/office/store';export * from './lib/office/devices';export * from './app/api/office/route';export * from './lib/office/worker';",resolveDir:process.cwd()},platform:'node',format:'cjs',bundle:true,outfile:'artifacts/stage-office.cjs',external:['@aws-sdk/*'],plugins:[{name:'offline',setup(b){
 b.onResolve({filter:/^(server-only|@\/lib\/inventory\/mutationSession|@\/lib\/inquiry\/runtime\/config)$|ai\/gateway\/(novaProvider|commonBudget)$/},()=>({path:'test',namespace:'local'}));
 b.onLoad({filter:/.*/,namespace:'local'},()=>({contents:"export const inventoryVerifiedReadSession=async()=>global.user,runtimeConfig=()=>({table:'office',queueUrl:'none'}),reservePaidAttempt=null,settlePaidAttempt=null,NovaGatewayProvider=null,novaModelForTier=null;"}))
 }}]});
 const store=require('../../artifacts/stage-office.cjs');
 global.tokens=[];global.conflicts=['TransactionConflict','TransactionConflict'];
 await store.tx([]);assert.equal(global.tokens.length,3);assert.equal(new Set(global.tokens).size,1);
 global.conflicts=['ConditionalCheckFailed'];await assert.rejects(store.tx([]),/collision/);assert.equal(global.tokens.length,4);delete global.tokens;
 const api=require('../../artifacts/stage-office.cjs'),post=async body=>api.POST(new Request('https://local/api/office',{method:'POST',headers:{origin:'https://local',host:'local','content-type':'application/json'},body:JSON.stringify({requestId:crypto.randomUUID(),...body})})),snapshot=async()=> (await (await api.GET()).json()).tasks;
 assert.equal((await post({action:'settings',agent:'listing',name:'開発担当'})).status,409);
 assert.equal((await (await api.GET()).json()).agents[2].name,'出品担当');
 const result=await post({action:'task',agent:'listing',text:'下書き'});assert.equal(result.status,200);
 await api.runOffice();let [t]=await snapshot();assert.equal(t.status,'waiting_input');
 const act=async(action,extra={})=>{assert.equal((await post({action,id:t.id,updatedAt:t.updatedAt,...extra})).status,200)};
 await act('answer',{text:'在庫',inventoryId:'abcd1234'});await api.runOffice();[t]=await snapshot();assert.match(t.result,/検証用チェア/);
 await act('handoff',{agent:'analysis',text:'月間確認'});await api.runOffice();await api.runOffice();
 t=(await snapshot()).find(y=>y.id===t.id);assert.match(t.result,/比較可能粗利/);
 assert.equal(t.status,'completed');assert.equal((await post({action:'review',id:t.id,updatedAt:t.updatedAt})).status,409);
 user.role='EDITOR';assert.equal((await api.GET()).status,403);assert.equal((await post({action:'task',agent:'listing',inventoryId:'abcd1234',text:'下書き'})).status,403)
 user.role='ADMIN'
 const manual='メールを送る前に必ず確認を取る';
 const save={action:'manual',agent:'listing',version:0,manual};
 user.role='EDITOR';assert.equal((await post(save)).status,403);
 user.role='ADMIN';assert.equal((await post(save)).status,200);
 assert.equal((await post(save)).status,409);
 const cfg=await (await api.GET()).json();
 assert.equal(cfg.agents[2].manual,manual);assert(!cfg.agents[0].manual);
 const created=await (await post({action:'task',agent:'listing',inventoryId:'abcd1234',text:'ルール付き下書き'})).json();
 await api.runOffice();t=(await snapshot()).find(x=>x.id===created.id);
 assert.equal(t.status,'completed');assert.equal(t.manualSnapshot,manual);
 assert(!t.approved);
 t=(await snapshot()).find(x=>x.id===created.id);
 await act('handoff',{agent:'analysis',text:'月間確認'});await api.runOffice();await api.runOffice();
 t=(await snapshot()).find(x=>x.id===created.id);
 assert.equal(t.status,'completed');assert(!t.approved);assert.match(t.result,/協力担当/);
 user.role='ADMIN';
 records.set('OFFICE#BELLO#room localHealth',{data:{at:Date.now(),mail:true}});
 assert.equal((await post({action:'task',agent:'listing',text:'禁止',codex:true})).status,409);
 const ai=await (await post({action:'task',agent:'dev',text:'検証',codex:true})).json();
 await api.runOffice(ai.id);assert.equal((await snapshot()).find(x=>x.id===ai.id).status,'queued');
 await api.run(ai.id,async p=>{assert.match(p,/検証/);return '回答'});t=(await snapshot()).find(x=>x.id===ai.id);
 assert.equal(t.result,'回答');
 const email={id:t.id,updatedAt:t.updatedAt,to:'test@example.org',subject:'確認',body:'本文'};
 const draftMail={...email,id:created.id,updatedAt:(await snapshot()).find(x=>x.id===created.id).updatedAt};
 const draftPreview=await (await post({...draftMail,action:'mailPreview'})).json();
 assert(draftPreview.preview);
 assert.equal((await post({...draftMail,action:'mailSend',preview:draftPreview.preview})).status,409);
 assert(!records.has('OFFICE#BELLO#outbox '+created.id));
 const stale=await (await post({action:'task',agent:'listing',inventoryId:'abcd1234',text:'手順変更試験'})).json();
 await api.runOffice();const parent=(await snapshot()).find(x=>x.id===stale.id);
 assert.equal((await post({action:'handoff',id:parent.id,updatedAt:parent.updatedAt,agent:'analysis',text:'月間確認'})).status,200);
 assert.equal((await post({...save,version:cfg.version,manual:'変更後'})).status,200);
 await api.runOffice();await api.runOffice();
 assert.equal((await snapshot()).find(x=>x.id===stale.id).status,'failed');
 assert.equal((await post({...draftMail,action:'mailPreview'})).status,409);
 const preview=(await (await post({...email,action:'mailPreview'})).json()).preview;
 assert(preview);
 const confirm={...email,action:'mailSend',preview,confirm:true};
 for(const patch of [{to:'other@example.org'},{subject:'変更'},{body:'書換'},{confirm:false}])assert.equal((await post({...confirm,...patch})).status,409);
 assert.equal((await post(confirm)).status,200);
 assert.equal((await post(confirm)).status,409);
 await require('./device-flow.cjs')({api,user,post,snapshot,records});
 user.role='VIEWER';assert.equal((await post({action:'message',text:'禁止'})).status,403);
 console.log('PASS offline request / recovery / answer / listing / analysis / handoff / approval / demotion / viewer');
})().catch(e=>{console.error(e);process.exitCode=1})