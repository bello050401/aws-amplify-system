import assert from 'node:assert/strict';
import {externalCatalogPage,EconveniHttpSession} from '../lib/listing/econveni/httpSession';
import {observedChannel,overlayManualStatuses,titleSimilarity,type ManualLink,type ExternalProduct} from '../lib/listing/econveni/manualSyncModel';
import {econveniDatabase as db} from '../lib/listing/econveni/runtimeStore';
import {manualWriteRestriction} from '../lib/listing/econveni/manualWriteGuard';
import {linkExternalProduct,unlinkExternalProduct,productFingerprint} from '../lib/listing/econveni/manualSync';
import {inventoryDdb} from '../lib/inventory/categoryPersistence';
import type {EcCatalog} from '../lib/listing/ecManagement';
import iconv from 'iconv-lite';
const makeRow=(id='123')=>`<tr><td><input name="pidlist" value="${id}"></td><td>${id}</td><td><img src="https://img.e-conveni.net/smart/products/9350/${id}_1.jpg"></td><td><a href="product.php?action=product_update&products_id=${id}" title="">テスト 椅子①</a></td><td><a href="yahoo.php">出</a><a href="https://page.auctions.yahoo.co.jp/jp/auction/h1234567890">ID</a></td><td>外</td><td>外</td><td><a href="shops.php">未</a><a href="https://mercari-shops.com/products/abc">ID</a></td><td>外</td><td>外</td><td>2</td><td>12300</td></tr>`;
const makePage=(row=makeRow(),total=1)=>({url:'https://smart.e-conveni.net/products.php',status:200,html:`<form><select name="scop"><option>商品名</option></select></form>検索結果 : ${total}件<table>${row}</table>`});
let passed=0;function test(name:string,fn:()=>void){fn();passed++;console.log('PASS '+name);}
async function main(){
 process.env.CONVERSATION_TABLE_NAME='Conversation-unit-test';
 const product=externalCatalogPage(makePage()).products[0];
 {
  const session=new EconveniHttpSession();
  let queries=0;
  Object.assign(session,{
   productPage:async()=>({...makePage(),html:'<form method="post" action="product.php"><input name="products_id" value="123"><input name="products_name" value="F2 CHAIR / COMPLEX（1923～2002）"></form>'}),
   request:async(url:string)=>{
    queries++;
    if(queries%2===1)return makePage(makeRow('456'));
    assert.equal(new URL(url).searchParams.get('query'),'F2 CHAIR');
    return makePage(makeRow(queries===2?'123':'456'));
   }
  });
  assert.equal((await session.readExternalProduct('123')).productId,'123');
  await assert.rejects(session.readExternalProduct('123'),/CONTRACT_CHANGED/);
  assert.equal(queries,4);
  console.log('PASS fallback catalog lookup only accepts the requested product ID');
 }
 test('three channel states and stable IDs',()=>{assert.equal(product.channels.YAHOO.state,'ACTIVE');assert.equal(product.channels.MERCARI_SHOPS.state,'INACTIVE');assert.equal(product.channels.BASE.state,'EXCLUDED');assert.equal(product.channels.YAHOO.listingId,'h1234567890');assert.equal(product.quantity,2);});
 test('duplicate remote product rejected',()=>assert.throws(()=>externalCatalogPage(makePage(makeRow()+makeRow(),2))));
 test('unsafe photo host rejected',()=>assert.throws(()=>externalCatalogPage(makePage(makeRow().replace('https://img.e-conveni.net','https://evil.invalid')))));
 test('unknown status rejected',()=>assert.throws(()=>externalCatalogPage(makePage(makeRow().replace('>出<','>不明<')))));
 test('active without external ID rejected',()=>assert.throws(()=>externalCatalogPage(makePage(makeRow().replace('https://page.auctions.yahoo.co.jp/jp/auction/h1234567890','javascript:bad')))));
 test('wrong product link rejected',()=>assert.throws(()=>externalCatalogPage(makePage(makeRow().replace('products_id=123','products_id=999')))));
 test('logged out/partial HTML rejected',()=>assert.throws(()=>externalCatalogPage({url:makePage().url,status:200,html:'login'})));
 const link:ManualLink={inventoryId:'inventory',productId:'123',inventoryName:'name',remoteTitle:product.title,linkedAt:'2026-01-01',actor:'test',revision:1,baseline:product.channels};
 test('same ID nonactive shows stopped',()=>assert.equal(observedChannel(product,'MERCARI_SHOPS',link,'2026-01-02').state,'STOPPED'));
 test('excluded never treated as stopped',()=>assert.equal(observedChannel(product,'BASE',link,'2026-01-02').state,'ERROR'));
 test('missing product never treated as stopped',()=>assert.equal(observedChannel(null,'YAHOO',link,'2026-01-02').state,'ERROR'));
 test('cleared external ID never treated as stopped',()=>assert.equal(observedChannel({...product,channels:{...product.channels,YAHOO:{state:'INACTIVE',listingId:null,listingUrl:null}}},'YAHOO',link,'2026-01-02').state,'UNLISTED'));
 test('manual refresh preserves pending and newer commands',()=>{const catalog:EcCatalog={channels:{YAHOO:{inventory:{state:'PENDING',externalId:'id',url:null,checkedAt:'2026-01-01'}},BASE:{inventory:{state:'ACTIVE',externalId:'new',url:null,checkedAt:'2026-01-03'}}},errors:[],archivedIds:[]};overlayManualStatuses(catalog,{snapshot:{version:'v',checkedAt:'2026-01-02',products:[product]},links:[link]});assert.equal(catalog.channels.YAHOO!.inventory.state,'PENDING');assert.equal(catalog.channels.BASE!.inventory.externalId,'new');});
 test('only explicitly linked inventory changes',()=>{const catalog=overlayManualStatuses({channels:{},errors:[],archivedIds:[]},{snapshot:{version:'v',checkedAt:'2026-01-02',products:[product]},links:[]});assert.deepEqual(catalog.channels,{});});
 test('title similarity only ranks, normalizes full-width',()=>{assert.equal(titleSimilarity('Ａ 椅子①','A 椅子1'),1);assert.ok(titleSimilarity('同じ椅子','同じ椅子')>titleSimilarity('同じ椅子','ソファ'));});
 const originalSend=db.send.bind(db);let linked=true;
 (db as any).send=async (command:any)=>{const pk=command.input.Key.pk;return {Item:pk.includes('MANUAL_LINK')?(linked?link:undefined):pk.includes('OBSERVED_CATALOG')?{products:[product]}:null};};
 assert.ok(await manualWriteRestriction('inventory','YAHOO'));passed++;console.log('PASS new read-only legacy binding blocks duplicate publication');
 assert.ok(await manualWriteRestriction('inventory','BASE','wrong'));passed++;console.log('PASS different BASE product ID blocked');
 linked=false;assert.equal(await manualWriteRestriction('inventory','YAHOO'),null);passed++;console.log('PASS existing unlinked command behavior unchanged');
 (db as any).send=originalSend;
 const originalInventorySend=inventoryDdb.send.bind(inventoryDdb),transactions:any[]=[];
 let stored:any[]=[],rejectTransaction=false;
 const snapshot={version:'version-a',checkedAt:new Date().toISOString(),products:[product]};
 (inventoryDdb as any).send=async()=>({Item:{id:'inventory',name:'Test',quantity:2,updatedAt:'v1'}});
 (db as any).send=async(command:any)=>{
  const input=command.input;
  if(input.TransactItems){transactions.push(input.TransactItems);if(rejectTransaction)throw Error('TransactionCanceledException');const value=input.TransactItems.find((t:any)=>t.Put?.Item.pk.includes('MANUAL_LINK'))?.Put.Item;if(value)stored=[value];return {};}
  if(input.Key?.pk==='ECONVENI#OBSERVED_CATALOG')return {Item:snapshot};
  if(input.Key?.pk==='ECONVENI#MANUAL_LINK#inventory')return {Item:stored[0]};
  if(input.FilterExpression)return {Items:input.ExpressionAttributeValues[':prefix']==='ECONVENI#MANUAL_LINK#'?stored:[]};
  return {};
 };
 const request={inventoryId:'inventory',productId:'123',version:'version-a',fingerprint:productFingerprint(product),confirmed:true};
 await assert.rejects(linkExternalProduct({...request,confirmed:false},'tester'));assert.equal(transactions.length,0);passed++;console.log('PASS unconfirmed link never writes');
 await assert.rejects(linkExternalProduct({...request,version:'stale'},'tester'));assert.equal(transactions.length,0);passed++;console.log('PASS stale snapshot never writes');
 await linkExternalProduct(request,'tester');assert.equal(transactions[0].length,4);assert.equal(transactions[0][1].ConditionCheck.ExpressionAttributeValues[':v'],'v1');assert.equal(transactions[0][2].Put.ConditionExpression,'attribute_not_exists(inventoryId) OR inventoryId=:id');assert.equal(transactions[0][3].Put.Item.inventoryId,'inventory');passed++;console.log('PASS atomic link verifies inventory version and unique owner; released owner reusable');
 rejectTransaction=true;await assert.rejects(linkExternalProduct(request,'tester'));assert.equal(stored[0].revision,1);passed++;console.log('PASS uncertain write is not retried');
 rejectTransaction=false;await assert.rejects(unlinkExternalProduct('inventory',99,'tester'));const count=transactions.length;await unlinkExternalProduct('inventory',1,'tester');assert.equal(transactions.length,count+1);assert.equal(transactions.at(-1)[0].Update.ExpressionAttributeValues[':yes'],true);passed++;console.log('PASS unlink checks revision and soft-deletes association only');
 const reconfirmed={...product,channels:{...product.channels,YAHOO:{...product.channels.YAHOO,listingId:'current-yahoo'}}};snapshot.products=[reconfirmed];const beforeReconfirm=transactions.length;await assert.rejects(linkExternalProduct({...request,fingerprint:productFingerprint(reconfirmed),confirmed:false},'tester',true));assert.equal(transactions.length,beforeReconfirm);await linkExternalProduct({...request,fingerprint:productFingerprint(reconfirmed)},'tester',true);const renewed=transactions.at(-1);assert.equal(renewed[3].Put.ConditionExpression,'revision=:revision');assert.equal(renewed[3].Put.ExpressionAttributeValues[':revision'],1);assert.equal(renewed[3].Put.Item.revision,2);assert.equal(renewed[3].Put.Item.productId,'123');assert.equal(renewed[3].Put.Item.baseline.YAHOO.listingId,'current-yahoo');assert.equal(renewed[1].ConditionCheck.ExpressionAttributeValues[':v'],'v1');assert.equal(renewed[2].Put.ConditionExpression,'attribute_not_exists(inventoryId) OR inventoryId=:id');assert(!renewed.some((x:any)=>x.Delete||x.Update));passed++;console.log('PASS explicit same-product reconfirm updates baseline under old revision, inventory version and same owner; no unlink');
 (db as any).send=originalSend;(inventoryDdb as any).send=originalInventorySend;
 const calls:string[]=[];const login='<form action="https://member.e-conveni.net/login.php?action=process" method="post"><input name="users_account"><input name="users_passwd"><input name="server_name" value="smart"></form>';
 const session=new EconveniHttpSession(async(input,init)=>{const u=new URL(String(input));calls.push((init?.method??'GET')+' '+u.pathname);const html=u.pathname==='/default.php'?login:(u.hostname==='member.e-conveni.net'||u.pathname==='/product.php')?'<form enctype="multipart/form-data" action="https://img.e-conveni.net/smart/functions.php"><input name="action" value="product_add"><input name="products_name"><input name="products_image" type="file"><textarea name="bikou"></textarea></form>':makePage(makeRow(u.searchParams.get('attribute_page')==='2'?'124':'123'),2).html;return new Response(new Uint8Array(iconv.encode(html,'euc-jp')),{headers:{'content-type':'text/html; charset=euc-jp'}});});
 await session.login({loginId:'fixture',password:'fixture'});const rows=await session.readExternalCatalog();assert.equal(rows.length,2);assert.deepEqual(calls.filter(c=>c.endsWith('products.php')),['GET /products.php','GET /products.php']);assert.equal(calls.filter(c=>c.startsWith('POST')).length,1);passed++;console.log('PASS pagination reads only, no write except login');
 console.log(`TOTAL ${passed} passed`);
}main().catch(e=>{console.error(e);process.exitCode=1;});
