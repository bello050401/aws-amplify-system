import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {EconveniHttpSession,EconveniHttpError,type HtmlPage,readForms} from '../lib/listing/econveni/httpSession';
import {editOnlyChanges,editOnlyExpected,editOnlyFingerprint,editOnlyView,exactObject,validateEditOnlyForm,type EditOnlySnapshot} from '../lib/listing/econveni/editOnlyModel';
import {EditOnlyWorkflow,type EditOnlyReceipt,type EditOnlyStore,type EditOnlySession} from '../lib/listing/econveni/editOnlyWorkflow';
import {EconveniWorkflowStore} from '../lib/listing/econveni/workflowStore';
import {TransactWriteCommand,type TransactWriteCommandInput} from '@aws-sdk/lib-dynamodb';

const url='https://smart.e-conveni.net/product.php?action=product_update&products_id=9997316';
const markup=`<form method="post" enctype="multipart/form-data" action="https://img.e-conveni.net/smart/functions.php"><input type="hidden" name="action" value="product_update"><input type="hidden" name="users_id" value="9350"><input type="hidden" name="products_id" value="9997316"><input type="hidden" name="mode" value=""><input type="hidden" name="base_flg" value="keep-link"><input name="products_name" value="Marenco"><textarea name="products_description">old condition</textarea><textarea name="mercariShops_description">old shops</textarea><textarea name="base_detail">old base</textarea><textarea name="fril_detail">old fril</textarea><textarea name="explanation">old explanation</textarea><input name="products_price" value="348000"><input name="products_willprice" value="348000"><input name="mercariShops_price" value="378000"><input name="base_price" value="360000"><input name="products_quantity" value="1"><input name="base_stock" value="1"><textarea name="bikou">KEEP NOTE WITHOUT INVENTORY BINDING</textarea><input type="file" name="products_image"></form><img src="https://img.e-conveni.net/smart/products/9350/9997316_1.jpg">`;
const page=(html=markup):HtmlPage=>({url,status:200,html});
function snapshot(html=markup):EditOnlySnapshot{const raw={productId:'9997316',accountId:'9350',form:readForms(page(html))[0],images:['https://img.e-conveni.net/smart/products/9350/9997316_1.jpg']};validateEditOnlyForm(page(html),raw.form,raw.productId,raw.accountId);return {...raw,fingerprint:editOnlyFingerprint(raw)};}
function mutate(snapshot:EditOnlySnapshot,name:string,value:string):EditOnlySnapshot{const raw={productId:snapshot.productId,accountId:snapshot.accountId,images:snapshot.images,form:{...snapshot.form,fields:snapshot.form.fields.map(f=>f.name===name?{...f,value}:f)}};return {...raw,fingerprint:editOnlyFingerprint(raw)};}
function reorderMaps<T>(value:T):T{
 if(Array.isArray(value))return value.map(reorderMaps) as T;
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).reverse().map(([key,item])=>[key,reorderMaps(item)])) as T;
 return value;
}
function legacyFingerprint(snapshot:EditOnlySnapshot):string{
 const form={...snapshot.form,fields:snapshot.form.fields.map(f=>({...f,value:['txtCount1','txtCount2','txtCountMercari1','txtCountMercari2','txtCountMercariShops1','txtCountMercariShops2'].includes(f.name)?'':f.value.replace(/\r\n/g,'\n')}))};
 return createHash('sha256').update(JSON.stringify({productId:snapshot.productId,accountId:snapshot.accountId,form,images:snapshot.images})).digest('hex');
}

async function formSecurity(){
 snapshot();assert.equal(editOnlyView(snapshot()).base_price,'360000');
 for(const changes of [{action:'product_delete'},{mode:''},{products_id:'7'},{bikou:'bind'},{products_quantity:'0'},{products_image:'x'},{products_price:'-1'},{products_price:'1.5'},{products_price:'1e4'},{products_price:' 0'},{products_name:''}])assert.throws(()=>editOnlyChanges(changes));
 assert.equal(editOnlyChanges({products_price:'0'}).products_price,'0');assert.throws(()=>editOnlyChanges(new FormData()));assert.throws(()=>exactObject({productId:'9997316',operation:'delete'},['productId']));
 for(const html of [markup.replace('value="product_update"','value="product_delete"'),markup.replace('name="users_id" value="9350"','name="users_id" value="1"'),markup.replace('</form>','<input type="hidden" name="action" value="product_delete"></form>'),markup.replace('</form>','<input type="hidden" name="products_id" value="9997316"></form>'),markup.replace('</form>','<input type="hidden" name="operation" value="delete"></form>'),markup.replace('name="mode" value=""','name="mode" value="delete"'),markup.replace('</form>','<input type="hidden" name="mode" value=""></form>'),markup.replace('https://img.e-conveni.net/smart/functions.php','https://evil.invalid/smart/functions.php'),markup.replace('name="products_description"','type="hidden" name="products_description"').replace('<textarea type=','<input type=')])assert.throws(()=>snapshot(html));
 assert.throws(()=>editOnlyExpected(snapshot(),{products_name:'Marenco'}));
 const expected=editOnlyExpected(snapshot(),{products_description:'new condition',products_price:'0'});
 for(const key of ['products_quantity','base_stock','bikou','users_id','products_id','base_flg'])assert.equal(expected.form.fields.find(f=>f.name===key)?.value,snapshot().form.fields.find(f=>f.name===key)?.value);
 assert.deepEqual(expected.images,snapshot().images);
 for(const name of ['products_id[]','products_id[x]','users_id[]','users.id','users id','products.id','products id','action[]','mode[]','dispatch','task'])assert.throws(()=>snapshot(markup.replace('</form>',`<input type="hidden" name="${name}" value="delete"></form>`)));
 const counters=markup.replace('</form>','<input name="txtCount1" value="7"><input name="txtCount2" value="7"><input name="txtCountMercariShops1" value="0"><input name="txtCountMercariShops2" value="0"></form>');
 const titleExpected=editOnlyExpected(snapshot(counters),{products_name:'New Marenco title'});
 const titleReadback=mutate(mutate(titleExpected,'txtCount1','17'),'txtCount2','17');assert.equal(titleExpected.fingerprint,titleReadback.fingerprint);
 assert.notEqual(titleExpected.fingerprint,mutate(titleReadback,'products_name','Wrong product title').fingerprint);
 const malformed=markup.replace('<form method=','<table><form method=').replace('<input type="hidden" name="action"','<tr><td><input type="hidden" name="action"').replace('</form>','</td></tr></form></table>');assert.equal(snapshot(malformed).form.fields.length,snapshot().form.fields.length);
 const protectedSnapshot=snapshot(markup.replace('</form>','<select name="yahoo_setting_id"><option value="one">One</option><option value="two">Two</option></select></form>'));
 assert.equal(editOnlyFingerprint(protectedSnapshot),editOnlyFingerprint(reorderMaps(protectedSnapshot)),'Dynamo map key order must not change comparison');
 const legacyFingerprintSnapshot:EditOnlySnapshot={...protectedSnapshot,fingerprint:'legacy-stored-hash'};
 assert.equal(editOnlyFingerprint(legacyFingerprintSnapshot),editOnlyFingerprint(protectedSnapshot),'stored fingerprint must not hash itself');
 for(const [key,value] of [['bikou','changed note'],['products_quantity','0'],['base_stock','0'],['products_id','123'],['users_id','123'],['action','product_delete'],['base_flg','changed-link'],['products_description','different content'],['products_price','1']])assert.notEqual(editOnlyFingerprint(mutate(protectedSnapshot,key,value)),editOnlyFingerprint(protectedSnapshot),key+' stays protected');
 assert.notEqual(editOnlyFingerprint({...protectedSnapshot,accountId:'123'}),editOnlyFingerprint(protectedSnapshot));
 assert.notEqual(editOnlyFingerprint({...protectedSnapshot,images:[...protectedSnapshot.images,'https://img.e-conveni.net/smart/products/9350/9997316_2.jpg']}),editOnlyFingerprint(protectedSnapshot));
 assert.notEqual(editOnlyFingerprint({...protectedSnapshot,form:{...protectedSnapshot.form,action:'https://img.e-conveni.net/smart/functions.php?action=delete'}}),editOnlyFingerprint(protectedSnapshot));
 assert.notEqual(editOnlyFingerprint({...protectedSnapshot,form:{...protectedSnapshot.form,fields:[...protectedSnapshot.form.fields].reverse()}}),editOnlyFingerprint(protectedSnapshot),'form list order stays protected');
 assert.notEqual(editOnlyFingerprint({...protectedSnapshot,form:{...protectedSnapshot.form,fields:protectedSnapshot.form.fields.map(f=>f.name==='yahoo_setting_id'?{...f,options:[...f.options].reverse()}:f)}}),editOnlyFingerprint(protectedSnapshot),'option list order stays protected');
}
async function httpSafety(){
 let current=markup,updates=0,reserves=0,body='',redirectFollowed=false;
 const login='<form method="post" action="https://member.e-conveni.net/login.php?action=process"><input name="users_account"><input type="password" name="users_passwd"><input type="hidden" name="server_name" value="smart10"></form>';
 const html=(text:string)=>new Response(text,{headers:{'content-type':'text/html;charset=utf-8'}});
 const transport:typeof fetch=async(input,init)=>{
  const target=String(input);
  if(target.includes('default.php'))return html(login);
  if(target.includes('member.e-conveni.net/login.php'))return html('ok');
  if(target.includes('action=product_add'))return html(markup);
  if(target===url)return html(current);
  if(target==='https://img.e-conveni.net/smart/functions.php'){
   assert.equal(reserves,1);assert.equal(init?.method,'POST');updates++;body=Buffer.from(init?.body as Buffer).toString('ascii');
   return new Response(null,{status:302,headers:{location:'https://smart.e-conveni.net/functions.php?action=delete_product'}});
  }
  redirectFollowed=true;throw Error('unexpected request');
 };
 const session=new EconveniHttpSession(transport);await session.login({loginId:'user',password:'password'});
 const before=await session.editOnlyProductSnapshot('9997316');
 current=markup.replace('value="1"','value="2"');
 await assert.rejects(session.updateOnlyProduct(before,{products_description:'changed'},async()=>{reserves++;}));assert.equal(reserves,0);assert.equal(updates,0);
 current=markup;
 await assert.rejects(session.updateOnlyProduct(reorderMaps({...before,fingerprint:legacyFingerprint(before)}),{products_description:'changed'},async()=>{reserves++;}));
 assert.equal(updates,1);assert.equal(redirectFollowed,false);assert.match(body,/name="action"\r\n\r\nproduct_update/);assert.match(body,/KEEP NOTE WITHOUT INVENTORY BINDING/);assert.match(body,/keep-link/);assert.doesNotMatch(body,/filename=|BELLO_INVENTORY_ID=/);
 await assert.rejects(session.updateOnlyProduct(before,{products_description:'changed again'},async()=>{reserves++;}));assert.equal(updates,1);
 const failed=new EconveniHttpSession(transport);await failed.login({loginId:'user',password:'password'});const fresh=await failed.editOnlyProductSnapshot('9997316');
 await assert.rejects(failed.updateOnlyProduct(fresh,{products_description:'changed'},async()=>{throw Error('durable reservation failed');}));assert.equal(updates,1);
 for(const status of [302,307,308]){
  let followed=false,productRedirect=false;
  const redirected=new EconveniHttpSession(async(input,init)=>{
   const target=String(input);if(target.includes('default.php'))return html(login);if(target.includes('member.e-conveni.net/login.php'))return html('ok');if(target.includes('action=product_add'))return html(markup);
   if(target===url){productRedirect=true;return new Response(null,{status,headers:{location:'https://smart.e-conveni.net/functions.php?action=delete_product'}});}
   followed=true;throw Error('forbidden redirect');
  },{editOnly:true});
  await redirected.login({loginId:'user',password:'password'});await assert.rejects(redirected.editOnlyProductSnapshot('9997316'));assert(productRedirect);assert.equal(followed,false);
 }
 // Strict login itself must not become a command relay, even via same-origin redirects.
 for(const step of ['initial','registration','login','login-action','login-hidden']){
  let followed=false;
  const strict=new EconveniHttpSession(async(input)=>{
   const target=String(input);
   if(target.includes('default.php'))return step==='initial'?new Response(null,{status:302,headers:{location:'https://smart.e-conveni.net/functions.php?action=delete_product'}}):html(step==='login-action'?login.replace('?action=process','?action=process&action=delete'):step==='login-hidden'?login.replace('</form>','<input type="hidden" name="dispatch" value="delete"></form>'):login);
   if(target.includes('member.e-conveni.net/login.php'))return step==='login'?new Response(null,{status:302,headers:{location:'https://smart.e-conveni.net/functions.php?action=delete_product'}}):html('ok');
   if(target.includes('action=product_add'))return new Response(null,{status:302,headers:{location:'https://smart.e-conveni.net/functions.php?action=delete_product'}});
   followed=true;throw Error('forbidden login redirect');
  },{editOnly:true});
  await assert.rejects(strict.login({loginId:'user',password:'password'}));assert.equal(followed,false);
 }
 // The observed public form uses server_name=smart10 and a trailing empty '&'.
 // Send only the fixed canonical endpoint; extra keys, aliases and routing remain closed.
 for(const suffix of ['','&','&&'])for(const route of ['smart1','smart7','smart10','smart99']){
  let credentialPosts=0;
  const observed=login.replace('?action=process',`?action=process${suffix}`).replace('value="smart10"',`value="${route}"`);
  const strict=new EconveniHttpSession(async(input,init)=>{
   const target=String(input);if(target.includes('default.php'))return html(observed);
   if(init?.method==='POST'){assert.equal(target,'https://member.e-conveni.net/login.php?action=process');const sent=new URLSearchParams(String(init.body));assert.equal(sent.get('server_name'),route);for(const key of ['server_name','users_account','users_passwd'])assert.equal(sent.getAll(key).length,1);assert.equal([...sent.keys()].length,3);credentialPosts++;return html('ok');}
   if(target.includes('action=product_add'))return html(markup);throw Error('unexpected request');
  },{editOnly:true});
  await strict.login({loginId:'user',password:'password'});assert.equal(credentialPosts,1);
 }
 for(const extra of ['&operation=delete','&action=process','#delete','#']){
  let credentialPosts=0;const strict=new EconveniHttpSession(async(input,init)=>{if(init?.method==='POST')credentialPosts++;return html(login.replace('?action=process',`?action=process${extra}`));},{editOnly:true});
  await assert.rejects(strict.login({loginId:'user',password:'password'}));assert.equal(credentialPosts,0);
 }
 for(const routing of ['smart','smart0','smart00','smart01','smart100','other','smart10/','smart10\n',' smart10','https://evil.invalid','smart10&action=delete']){
  let credentialPosts=0;const strict=new EconveniHttpSession(async(input,init)=>{if(init?.method==='POST')credentialPosts++;return html(login.replace('value="smart10"',`value="${routing}"`));},{editOnly:true});
  await assert.rejects(strict.login({loginId:'user',password:'password'}));assert.equal(credentialPosts,0);
 }
 for(const changed of [login.replace('name="users_account"','type="hidden" name="users_account"'),login.replace('type="password"','type="hidden"'),login.replace('<input type="hidden" name="server_name" value="smart10">',''),login.replace('</form>','<input type="hidden" name="server_name" value="smart10"></form>'),login.replace('member.e-conveni.net','evil.invalid'),login.replace('member.e-conveni.net','user:pass@member.e-conveni.net'),login.replace('/login.php','/functions.php')]){
  let credentialPosts=0;const strict=new EconveniHttpSession(async(input,init)=>{if(init?.method==='POST')credentialPosts++;return html(changed);},{editOnly:true});await assert.rejects(strict.login({loginId:'user',password:'password'}));assert.equal(credentialPosts,0);
 }
 for(const destination of ['https://smart.e-conveni.net/','https://smart.e-conveni.net/default.php'])for(const status of [302,303]){
  let credentialPosts=0,landings=0;
  const strict=new EconveniHttpSession(async(input,init)=>{
   const target=String(input);
   if(init?.method==='POST'){credentialPosts++;return new Response(null,{status,headers:{location:destination}});}
   if(target===destination&&credentialPosts){landings++;assert.equal(init?.method,'GET');assert.equal(init?.body,undefined);return html('inert home');}
   if(target==='https://smart.e-conveni.net/default.php')return html(login);
   if(target.includes('action=product_add'))return html(markup);throw Error('unexpected request');
  },{editOnly:true});
  await strict.login({loginId:'user',password:'password'});assert.equal(credentialPosts,1);assert.equal(landings,1);
 }
 for(const destination of ['https://smart.e-conveni.net/?action=delete','https://smart.e-conveni.net/?','https://smart.e-conveni.net/#','https://smart.e-conveni.net/#delete','https://smart.e-conveni.net/functions.php?action=delete_product','https://member.e-conveni.net/','https://user:pass@smart.e-conveni.net/','https://evil.invalid/']){
  let followed=false;const strict=new EconveniHttpSession(async(input,init)=>{
   if(init?.method==='POST')return new Response(null,{status:302,headers:{location:destination}});
   if(String(input)==='https://smart.e-conveni.net/default.php')return html(login);followed=true;throw Error('forbidden redirect');
  },{editOnly:true});await assert.rejects(strict.login({loginId:'user',password:'password'}));assert.equal(followed,false);
 }
 for(const status of [307,308]){
  let posts=0,followed=false;const strict=new EconveniHttpSession(async(input,init)=>{if(init?.method==='POST'){posts++;return new Response(null,{status,headers:{location:'https://smart.e-conveni.net/'}});}if(String(input)==='https://smart.e-conveni.net/default.php')return html(login);followed=true;throw Error('replayed credentials');},{editOnly:true});await assert.rejects(strict.login({loginId:'user',password:'password'}));assert.equal(posts,1);assert.equal(followed,false);
 }
 // The one approved auth redirect grants no permission to follow another GET redirect.
 {
  let rootGets=0,commandFollowed=false;const strict=new EconveniHttpSession(async(input,init)=>{
   const target=String(input);if(target==='https://smart.e-conveni.net/default.php')return html(login);
   if(init?.method==='POST')return new Response(null,{status:302,headers:{location:'https://smart.e-conveni.net/'}});
   if(target==='https://smart.e-conveni.net/'){rootGets++;return new Response(null,{status:302,headers:{location:'https://smart.e-conveni.net/functions.php?action=delete_product'}});}
   commandFollowed=true;throw Error('forbidden second hop');
  },{editOnly:true});await assert.rejects(strict.login({loginId:'user',password:'password'}));assert.equal(rootGets,1);assert.equal(commandFollowed,false);
 }
}
function harness(){
 let receipt:EditOnlyReceipt|null=null,remote=snapshot(),writes=0,reservations=0,readFails=false,sendMode='success',commitFails=false;
 const store:EditOnlyStore={async read(){return receipt?structuredClone(receipt):null;},async commit(previous,next,reserve=false){if(commitFails)throw Error('commit unavailable');assert.equal(previous?.revision??0,receipt?.revision??0);if(reserve){reservations++;assert.equal(next.state,'PENDING');}receipt={...structuredClone(next),revision:(previous?.revision??0)+1,updatedAt:new Date().toISOString()};return structuredClone(receipt);}};
 const session:EditOnlySession={async editOnlyProductSnapshot(){if(readFails)throw Error('read failed');return structuredClone(remote);},async updateOnlyProduct(before,changes,reserve){assert.equal(before.fingerprint,remote.fingerprint);await reserve();assert.equal(receipt?.state,'PENDING');writes++;if(sendMode==='access-denied')throw new EconveniHttpError('ACCESS_DENIED');if(sendMode==='timeout-unapplied'){readFails=true;throw Error('timeout');}remote=editOnlyExpected(before,changes);if(sendMode==='unrelated')remote=mutate(remote,'bikou','concurrent note');if(sendMode==='timeout-applied')throw Error('timeout');}};
 return {workflow:new EditOnlyWorkflow(store,session,'admin'),store,session,get receipt(){return receipt;},get writes(){return writes;},get reservations(){return reservations;},set mode(v:string){sendMode=v;},set readFails(v:boolean){readFails=v;},set commitFails(v:boolean){commitFails=v;}};
}
async function workflowSafety(){
 for(const mode of ['success','timeout-applied','timeout-unapplied','unrelated']){
  const h=harness();h.mode=mode;const loaded=await h.workflow.load('9997316');assert(loaded.ok);const operationId=randomUUID();const input={productId:'9997316',snapshotToken:loaded.review.snapshotToken,changes:{products_description:'new condition'},requestId:operationId};
  const saved=await h.workflow.save(input);assert(saved.ok);assert.equal(saved.status,mode==='timeout-unapplied'?'UNKNOWN':mode==='unrelated'?'CONFLICT':'VERIFIED');assert.equal(h.writes,1);assert.equal(h.reservations,1);
  await h.workflow.save(input);await h.workflow.load('9997316');assert.equal(h.writes,1);
  if(mode==='timeout-unapplied'){h.readFails=false;const checked=await h.workflow.reconcile('9997316',operationId);assert(checked.ok);assert.equal(checked.status,'CONFLICT');await h.workflow.save({...input,requestId:randomUUID()});assert.equal(h.writes,1);}
  await assert.rejects(h.workflow.reconcile('9997316',randomUUID()));
 }
 const h=harness(),loaded=await h.workflow.load('9997316');assert(loaded.ok);
 const input={productId:'9997316',snapshotToken:loaded.review.snapshotToken,changes:{products_description:'new condition'},requestId:randomUUID()};
 await assert.rejects(h.workflow.save({...input,snapshotToken:randomUUID()}));
 await assert.rejects(new EditOnlyWorkflow(h.store,h.session,'other-admin').save(input));
 h.commitFails=true;await assert.rejects(h.workflow.save(input));assert.equal(h.writes,0);assert.equal(h.reservations,0);
 const expired=harness(),fresh=await expired.workflow.load('9997316');assert(fresh.ok);const prior=await expired.store.read();assert(prior);await expired.store.commit(prior,{...prior,expiresAt:Date.now()-1});await assert.rejects(expired.workflow.save({...input,snapshotToken:fresh.review.snapshotToken}));assert.equal(expired.writes,0);
 const auth=harness();auth.mode='timeout-unapplied';const authReview=await auth.workflow.load('9997316');assert(authReview.ok);const op=randomUUID();await auth.workflow.save({...input,snapshotToken:authReview.review.snapshotToken,requestId:op});
 auth.session.editOnlyProductSnapshot=async()=>{throw new EconveniHttpError('ACCESS_DENIED');};await assert.rejects(auth.workflow.reconcile('9997316',op),e=>e instanceof EconveniHttpError&&e.code==='ACCESS_DENIED');
 const denied=harness();denied.mode='access-denied';const deniedReview=await denied.workflow.load('9997316');assert(deniedReview.ok);await assert.rejects(denied.workflow.save({...input,snapshotToken:deniedReview.review.snapshotToken}),e=>e instanceof EconveniHttpError&&e.code==='ACCESS_DENIED');assert.equal(denied.receipt?.state,'PENDING');assert.equal(denied.writes,1);
 // A pre-fix CONFLICT receipt must reconcile through a read only, without another send.
 const legacy=harness();legacy.mode='timeout-unapplied';const legacyReview=await legacy.workflow.load('9997316');assert(legacyReview.ok);const legacyOperation=randomUUID();await legacy.workflow.save({...input,snapshotToken:legacyReview.review.snapshotToken,requestId:legacyOperation});
 const legacyRecord=await legacy.store.read();assert(legacyRecord?.expected);
 const legacyExpected=reorderMaps(legacyRecord.expected);legacyExpected.fingerprint=legacyFingerprint(legacyExpected);
 assert.notEqual(legacyExpected.fingerprint,editOnlyFingerprint(legacyExpected));
 await legacy.store.commit(legacyRecord,{...reorderMaps(legacyRecord),state:'CONFLICT',expected:legacyExpected});
 legacy.session.editOnlyProductSnapshot=async()=>structuredClone(legacyRecord.expected!);
 const verified=await legacy.workflow.reconcile('9997316',legacyOperation);assert(verified.ok);assert.equal(verified.status,'VERIFIED');assert.equal(legacy.writes,1);assert.equal(legacy.reservations,1);
}
async function durablePrimitive(){
 let transaction:TransactWriteCommandInput|undefined;
 const client={send:async(command:unknown)=>{if(command instanceof TransactWriteCommand)transaction=command.input;return {};}};
 const store=new EconveniWorkflowStore('edit-only-product-9997316',client as never,'existing-workflow-table');await store.acquire();
 const receipt:EditOnlyReceipt={pk:'ECONVENI#NATIVE_RECEIPT#EDIT_ONLY#9997316',inventoryId:'edit-only-product-9997316',revision:0,updatedAt:'',actor:'admin',state:'PENDING',snapshotToken:randomUUID(),expiresAt:Date.now()+10000,before:snapshot(),expected:editOnlyExpected(snapshot(),{products_description:'changed'}),operationId:randomUUID()};
 await store.commitNative(null,receipt,[],true);assert(transaction);assert.equal(transaction.TransactItems?.length,2);
 const [account,product]=transaction.TransactItems!;assert.equal(account.Update?.Key?.pk,'ECONVENI#ACCOUNT');assert.match(account.Update?.ConditionExpression??'',/leaseUntil > :now.*attribute_not_exists\(blockedReason\).*lastSentAt/);assert.equal(product.Put?.Item?.pk,receipt.pk);assert.equal(product.Put?.Item?.state,'PENDING');assert.equal(product.Put?.ConditionExpression,'attribute_not_exists(pk)');assert(!transaction.TransactItems?.some(item=>item.Put?.Item?.pk==='ECONVENI#INVENTORY#edit-only-product-9997316'));
}
async function main(){await formSecurity();await httpSafety();await workflowSafety();await durablePrimitive();console.log('PASS edit-only: strict field/identity/action/account/form controls, concurrency, preserved notes/images/links/quantity, durable-before-send, duplicate/no-retry, timeout reconciliation, foreign/stale/expired review, failed reservation, account auth stops, redirect command isolation, atomic existing Dynamo reservation without binding');}
void main().catch(e=>{console.error(e);process.exitCode=1;});
