import {applyInventoryUpdateExpression} from "../lib/inventory/historyTransaction";
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {GetCommand,BatchGetCommand,TransactWriteCommand,type DynamoDBDocumentClient} from '@aws-sdk/lib-dynamodb';
import {createStockSplitService} from '../lib/inventory/stockSplitCore';
import type {StockSplitRequest} from '../lib/inventory/stockSplitInput';

function fixture(quantity=5) {
 const owner=randomUUID(),id=randomUUID(),time='2026-10-24T01:00:00Z';
 const source={id,sku:'QA-SOURCE',name:'元の商品',barcode:'SAME',quantity,updatedAt:time,createdAt:'2026-01-01T00:00:00Z',categoryIds:['sale','other'],categoryId:'sale',locationId:'office',purchasePrice:1200,transactionDate:'2026-01-01',salePrice:4000,damageNotes:'元のメモ',sourceSystem:'ZAICO',sourceInventoryId:'123',images:[{storageKey:'inventory/source.jpg',type:'NORMAL'}],customFields:JSON.stringify({material:'木',__belloEditedFields:['note']})};
 let rows=new Map<string,any>([[`Inventory/${id}`,structuredClone(source)],['Category/sale',{id:'sale'}],['Category/other',{id:'other'}],['Category/wholesale',{id:'wholesale'}]]);
 const state={fail:false,lost:false,copyFailure:false,copies:0,deleted:0,transactions:0,writes:[] as any[]};
 const db={send:async(c:any)=>{
  const p=c.input;if(c instanceof GetCommand)return {Item:structuredClone(rows.get(p.TableName+'/'+p.Key.id))};
  if(c instanceof BatchGetCommand)return {Responses:Object.fromEntries(Object.entries(p.RequestItems).map(([table,request]:[string,any])=>[table,request.Keys.map((key:any)=>structuredClone(rows.get(`${table}/${key.id}`))).filter(Boolean)]))};
  assert.ok(c instanceof TransactWriteCommand);state.transactions++;state.writes=p.TransactItems;const staged=new Map(rows);
  const reject=()=>{throw Object.assign(Error('conflict'),{name:'TransactionCanceledException'});};
  for(const op of p.TransactItems){
   if(op.Update){const u=op.Update,key=u.TableName+'/'+u.Key.id,r=staged.get(key),v=u.ExpressionAttributeValues;
    if(!r||r.updatedAt!==v[':version']||r.quantity!==v[':quantity']||r.deletedAt||r.outboundBatchId||r.outboundArrivalBatchId)reject();
    const next=applyInventoryUpdateExpression(r,u);staged.set(key,next);
   }else if(op.Put){const key=op.Put.TableName+'/'+op.Put.Item.id;if(op.Put.ConditionExpression&&staged.has(key))reject();staged.set(key,structuredClone(op.Put.Item));}
   else if(op.Delete)staged.delete(op.Delete.TableName+'/'+op.Delete.Key.id);
  }
  if(state.fail)reject();rows=staged;if(state.lost)throw Error('connection lost');return {};
 }} as unknown as DynamoDBDocumentClient;
 const run=createStockSplitService({db,table:n=>n,nextSku:async()=>randomUUID(),now:()=>time,copyPhotos:async(row,attempt)=>{state.copies++;if(state.copyFailure)throw Error('photo failed');return (row.images as Record<string,unknown>[]).map((image:any,i:number)=>({...image,storageKey:`inventory/${attempt}/${i}.jpg`}));},discardPhotos:async()=>{state.deleted++;}});
 const request:StockSplitRequest={inventoryId:id,mutationId:randomUUID(),expectedUpdatedAt:time,quantity:2,damageNotes:'右側に傷',barcode:'SAME',photos:[{storageKey:`inventory/mobile/${owner}/${randomUUID()}/${'a'.repeat(64)}.jpg`,type:'DAMAGE'}]};
 return {owner,source,state,request,run,get:(id:string)=>rows.get('Inventory/'+id),stocks:()=>[...rows].filter(([k])=>k.startsWith('Inventory/')).map(([,r])=>r),set:(r:any)=>rows.set('Inventory/'+r.id,r)};
}
test('残り3点と分割2点のタイトルを別々に保存・再送しても2件だけ',async()=>{const f=fixture(),r={...f.request,sourceName:'商品B',splitName:'商品C'};const a=await f.run(r,f.owner);assert.equal(f.get(a.sourceId).name,'商品B');assert.equal(f.get(a.splitId).name,'商品C');assert.equal(f.get(a.sourceId).quantity,3);assert.equal(f.get(a.splitId).quantity,2);assert.deepEqual(await f.run(r,f.owner),a);assert.equal(f.stocks().length,2);await assert.rejects(f.run({...r,splitName:'別名'},f.owner));});
test('タイトル変更を含む処理失敗では元の名前と数量を維持',async()=>{const f=fixture();f.state.fail=true;await assert.rejects(f.run({...f.request,sourceName:'商品B',splitName:'商品C'},f.owner));assert.deepEqual(f.get(f.source.id),f.source);assert.equal(f.stocks().length,1);});
test('空タイトルと長すぎるタイトルを拒否',async()=>{for(const change of [{sourceName:' '},{splitName:''},{splitName:'あ'.repeat(2001)}]){const f=fixture();await assert.rejects(f.run({...f.request,...change},f.owner));assert.equal(f.state.transactions,0);}});
for(const [qty,split] of [[5,2],[10,1],[2,2]])test(`在庫分け ${qty}→${split}: 数量・識別・写真・元情報`,async()=>{
 const f=fixture(qty),r=await f.run({...f.request,quantity:split},f.owner),source=f.get(r.sourceId),child=f.get(r.splitId);
 assert.notEqual(r.sourceId,r.splitId);assert.notEqual(source.sku,child.sku);assert.equal(source.quantity,qty-split);assert.equal(child.quantity,split);assert.equal(f.stocks().reduce((n,r)=>n+r.quantity,0),qty);
 for(const key of ['name','barcode','purchasePrice','transactionDate','salePrice','locationId','categoryIds'])assert.deepEqual(child[key],(f.source as any)[key]);
 assert.equal(child.damageNotes,'右側に傷');assert.equal(source.damageNotes,'元のメモ');assert.equal(child.images.length,2);assert.equal(child.images[1].type,'DAMAGE');assert.notEqual(child.images[0].storageKey,source.images[0].storageKey);assert.equal(child.images[1].storageKey,f.request.photos[0].storageKey);
 assert.equal(child.sourceInventoryId,undefined);assert.equal(child.sourceSystem,'BELLO');assert.equal(JSON.parse(child.customFields).material,'木');assert.ok(JSON.parse(source.customFields).__belloEditedFields.includes('quantity'));
});
test('無効数量・別人の写真・重複写真は書き込まない',async()=>{for(const input of [{quantity:6},{quantity:0},{quantity:-1},{quantity:1.5},{photos:[{storageKey:`inventory/mobile/${randomUUID()}/${randomUUID()}/${'b'.repeat(64)}.jpg`,type:'DAMAGE'}]}]){const f=fixture();await assert.rejects(f.run({...f.request,...input} as StockSplitRequest,f.owner));assert.deepEqual(f.get(f.source.id),f.source);assert.equal(f.state.transactions,0);}const f=fixture();await assert.rejects(f.run({...f.request,photos:[...f.request.photos,...f.request.photos]},f.owner));});
test('途中失敗で数量・複製・リンク・履歴を残さない',async()=>{const f=fixture();f.state.fail=true;await assert.rejects(f.run(f.request,f.owner));assert.deepEqual(f.get(f.source.id),f.source);assert.equal(f.stocks().length,1);assert.equal(f.state.deleted,1);});
test('写真保存失敗では数量を書き換えない',async()=>{const f=fixture();f.state.copyFailure=true;await assert.rejects(f.run(f.request,f.owner));assert.equal(f.state.transactions,0);assert.deepEqual(f.get(f.source.id),f.source);});
test('応答消失・同じ処理の再送で二重分割しない',async()=>{const f=fixture();f.state.lost=true;const a=await f.run(f.request,f.owner),b=await f.run(f.request,f.owner);assert.deepEqual(a,b);assert.equal(f.stocks().length,2);assert.equal(f.state.transactions,1);});
test('同時連打で数量を二重に減らさない',async()=>{const f=fixture();const r=await Promise.all([f.run(f.request,f.owner),f.run(f.request,f.owner)]);assert.deepEqual(r[0],r[1]);assert.equal(f.get(f.source.id).quantity,3);assert.equal(f.stocks().length,2);});
test('別端末の同時分割は片方だけ成功',async()=>{const f=fixture();const r=await Promise.allSettled([f.run(f.request,f.owner),f.run({...f.request,mutationId:randomUUID()},f.owner)]);assert.equal(r.filter(v=>v.status==='fulfilled').length,1);assert.equal(f.get(f.source.id).quantity,3);});
test('出庫中と到着待ちの在庫は分割しない',async()=>{for(const field of ['outboundBatchId','outboundArrivalBatchId']){const f=fixture();f.set({...f.source,[field]:'pending'});await assert.rejects(f.run(f.request,f.owner));assert.equal(f.state.transactions,0);}});

test('ヤフオク入金待ち予約は数量と注文を確認するまで分割しない',async()=>{
 const f=fixture(),pending={...f.source,customFields:JSON.stringify({material:'木',__belloYahooPayment:{state:'WAITING',quantityDeferred:true,candidateId:'order-candidate',auctionId:'g1247424811',sourceQuantity:5}})};
 f.set(pending);
 await assert.rejects(f.run(f.request,f.owner),/入金待ち/);
 assert.deepEqual(f.get(f.source.id),pending);assert.equal(f.state.transactions,0);assert.equal(f.state.copies,0);
});
test('処理IDを変更内容や実行者のすり替えに使えない',async()=>{const f=fixture();await f.run(f.request,f.owner);await assert.rejects(f.run({...f.request,damageNotes:'変更'},f.owner));await assert.rejects(f.run({...f.request,photos:[]},randomUUID()));assert.equal(f.stocks().length,2);});


import {importedStockTitle,STOCK_TITLE_META} from '../lib/inventory/managedStockTitle';
test('自動在庫接頭辞: 分割5→3+2と独立タイトルを同じ取引で保存',async()=>{const f=fixture(),title=importedStockTitle('【検品】椅子',5,'脚','RESTAGE');f.set({...f.source,name:title.name,customFields:JSON.stringify({[STOCK_TITLE_META]:title.metadata})});const result=await f.run({...f.request,sourceName:title.name,splitName:'【傷あり】別個体'},f.owner);assert.equal(f.get(result.sourceId).name,'【在庫3】【検品】椅子');assert.equal(f.get(result.splitId).name,'【在庫2】【傷あり】別個体');assert.equal(JSON.parse(f.get(result.splitId).customFields)[STOCK_TITLE_META].lastQuantity,2);});


test('業販3→2+1: 総数量・送料込み原価を保存し子だけ業者間、外部IDなし、社内分割完了',async()=>{
 const f=fixture(3);f.set({...f.source,externalProductId:'EC-OLD',shippingCost:600,customFields:JSON.stringify({material:'木',__yahooPurchaseImport:{auctionId:'auction',quantity:3,shipping:600},__belloEconveni:{productId:'old'}})});
 const request={...f.request,quantity:1,photos:[],damageNotes:'',barcode:''};
 const result=await f.run(request,f.owner,{wholesaleCategoryId:'wholesale',normalSaleCategoryIds:['sale'],receiptIdentity:'snapshot'});
 const parent=f.get(result.sourceId),child=f.get(result.splitId);
 assert.equal(parent.quantity,2);assert.equal(child.quantity,1);assert.equal(parent.quantity*parent.purchasePrice+child.quantity*child.purchasePrice,3600);
 assert.deepEqual(parent.categoryIds,['sale','other']);assert.deepEqual(child.categoryIds,['wholesale','other']);assert.equal(child.categoryId,'wholesale');assert.equal(JSON.parse(child.customFields).__belloWholesaleOnly,true);assert.equal(JSON.parse(parent.customFields).__belloWholesaleOnly,undefined);
 assert.equal(parent.externalProductId,'EC-OLD');assert.equal(child.externalProductId,undefined);assert.equal(child.barcode,'');assert.equal(JSON.parse(child.customFields).__belloEconveni,undefined);
 assert.deepEqual(JSON.parse(child.customFields).__yahooPurchaseImport,{auctionId:'auction',quantity:3,shipping:600});
 assert.equal(JSON.parse(parent.customFields).__belloWholesaleSplit.state,'INTERNAL_ONLY');
 assert.equal(JSON.parse(parent.customFields).__belloWholesaleSplit.jobId,undefined);
 assert.equal(f.state.writes.some(w=>w.Put?.TableName==='Candidates'),false);
 assert.deepEqual(await f.run(request,f.owner,{wholesaleCategoryId:'wholesale',normalSaleCategoryIds:['sale'],receiptIdentity:'snapshot'}),result);assert.equal(f.stocks().length,2);
 await assert.rejects(f.run(request,f.owner,{wholesaleCategoryId:'wholesale',receiptIdentity:'different'}));
});
test('業販売却済み・全量のsplitは拒否、並行変更/条件失敗で一切分割しない',async()=>{
 for(const patch of [{saleEndDate:'2026-11-28'},{isDeleted:true},{quantity:1},{updatedAt:'2026-11-28T00:00:00Z'}]){const f=fixture(3);f.set({...f.source,...patch});await assert.rejects(f.run({...f.request,quantity:1},f.owner,{wholesaleCategoryId:'wholesale'}));assert.equal(f.stocks().length,1);assert.equal(f.state.transactions,0);}
 const f=fixture(3);f.state.fail=true;await assert.rejects(f.run({...f.request,quantity:1},f.owner,{wholesaleCategoryId:'wholesale',extraWrites:[{ConditionCheck:{TableName:'Workflow',Key:{pk:'link'},ConditionExpression:'revision=:r',ExpressionAttributeValues:{':r':1}}}]}));assert.deepEqual(f.get(f.source.id),f.source);
});
test('業販0円と原価不明をそのまま継承し数量だけ分割',async()=>{for(const price of [0,null]){const f=fixture(3);f.set({...f.source,purchasePrice:price});const r=await f.run({...f.request,quantity:1},f.owner,{wholesaleCategoryId:'wholesale'});assert.equal(f.get(r.sourceId).purchasePrice,price);assert.equal(f.get(r.splitId).purchasePrice,price);}});

test('業販queue事前検証拒否は写真copyより先、在庫も写真も残さない',async()=>{const f=fixture(3);await assert.rejects(f.run({...f.request,quantity:1},f.owner,{wholesaleCategoryId:'wholesale',transactionWrites:()=>{throw Error('bad quantity binding');}}));assert.equal(f.state.copies,0);assert.equal(f.state.transactions,0);assert.deepEqual(f.get(f.source.id),f.source);});

test('設定済み33点の一部分割は親の業者間リンクも同一取引で外し販売を保持する',async()=>{const f=fixture(33);f.set({...f.source,categoryIds:['wholesale','sale','other'],categoryId:'wholesale'});const options={wholesaleCategoryId:'wholesale',normalSaleCategoryIds:['sale'],receiptIdentity:'v1'};const request={...f.request,quantity:1,photos:[]};const result=await f.run(request,f.owner,options),parent=f.get(result.sourceId),child=f.get(result.splitId);assert.equal(parent.quantity,32);assert.equal(child.quantity,1);assert.deepEqual(parent.categoryIds,['sale','other']);assert.equal(parent.categoryId,'sale');assert.deepEqual(child.categoryIds,['wholesale','other']);assert.equal(parent.purchasePrice*parent.quantity+child.purchasePrice*child.quantity,33*1200);assert.deepEqual(await f.run(request,f.owner,options),result);assert.equal(f.state.transactions,1);assert.equal(f.stocks().length,2);assert.ok(f.state.writes.some(w=>w.Delete?.TableName==='InventoryCategory'&&w.Delete.Key.id.includes(f.source.id)&&w.Delete.Key.id.includes('wholesale')));});
test('販売用分類のない業者間専用在庫は一部分割を拒否し変更しない',async()=>{const f=fixture(33),source={...f.source,categoryIds:['wholesale','other'],categoryId:'wholesale'};f.set(source);await assert.rejects(f.run({...f.request,quantity:3},f.owner,{wholesaleCategoryId:'wholesale',normalSaleCategoryIds:['sale']}),/販売用/);assert.deepEqual(f.get(source.id),source);assert.equal(f.state.copies+f.state.transactions,0);});

test('設定済みの同時更新拒否は数量・分類・分割を一切確定しない',async()=>{const f=fixture(33),source={...f.source,categoryIds:['sale','other','wholesale']};f.set(source);f.state.fail=true;await assert.rejects(f.run({...f.request,quantity:1},f.owner,{wholesaleCategoryId:'wholesale',normalSaleCategoryIds:['sale']}));assert.deepEqual(f.get(source.id),source);assert.equal(f.stocks().length,1);});
