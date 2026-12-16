import {createYahooPaymentReconciler} from '../lib/saleCandidates/yahooPaymentReconciler';
import {yahooPaymentKey,YAHOO_PAYMENT_QUEUE_STATE} from '../lib/saleCandidates/yahooPaymentModel';
import {applyInventoryUpdateExpression} from "../lib/inventory/historyTransaction";
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {GetCommand,BatchGetCommand,TransactWriteCommand,type DynamoDBDocumentClient} from '@aws-sdk/lib-dynamodb';
import {createSoldOutService,type SoldOutPorts} from '../lib/inventory/soldOutCore';
import {japanToday,type SoldOutRequest} from '../lib/inventory/soldOutInput';
import {createCandidateStore} from '../lib/saleCandidates/storeCore';
import type {SaleCandidate} from '../lib/saleCandidates/model';
import {saleAmounts,type SalePricing} from '../lib/inventory/salePricing';
import {summarizeSales} from '../lib/inventory/sales';
import {buildMonthlyAggregates} from '../lib/inventory/salesAggregate';
import {stockCountTitle} from '../lib/inventory/stockCountTitle';
import {wholesaleFact} from '../lib/inventory/analysis/wholesale';
import {buildInventoryValue} from '../lib/inventory/inventoryValue';
import {buildUsedGoodsLedger} from '../lib/inventory/usedGoodsLedger';
import {manualAcquisitionLot} from '../lib/inventory/analysis/normalize';
import {normalizedCapturedSalesRecords} from '../lib/inventory/analysis/salesProjection';

function fixture(quantity=5,withCandidate=false,overrides:Partial<SoldOutPorts>={}) {
  const id=randomUUID(), time='2026-10-24T01:00:00.000Z';
  const source={id,sku:'B-SOURCE',name:'椅子（元の商品名）',quantity,updatedAt:time,createdAt:'2026-09-01T00:00:00.000Z',categoryId:'active',categoryIds:['active','other'],locationId:'location',barcode:'SHARED-CODE',purchasePrice:1234,transactionDate:'2026-09-01',counterpartyName:'仕入先',purchaseQuantity:5,dailyPurchaseTotal:6170,salePrice:10000,market:'ヤフオク',externalProductId:'old-id',note:'元の備考',customFields:JSON.stringify({seatDimensions:'40cm',__belloEditedFields:['note'],__belloZaicoUnconvertedValues:[]}),images:[{storageKey:'inventory/source.jpg',type:'NORMAL'},{storageKey:'inventory/damage.jpg',type:'DAMAGE'}],sourceSystem:'ZAICO',sourceInventoryId:'98765',listingPartition:'ACTIVE'};
  let rows=new Map<string,any>([[`Inventory/${id}`,structuredClone(source)],...['active','sold','other'].map(x=>[`Category/${x}`,{id:x}]) as [string,any][]]);
  const candidate={id:'a'.repeat(64),state:'PENDING',updatedAt:time} as SaleCandidate;
  if(withCandidate)rows.set('Candidates/'+candidate.id,structuredClone(candidate));
  const state={fail:false,lost:false,copies:0,deleted:0,transactions:0,photoFailure:false};
  const committedTokens=new Map<string,string>();
  const db={send:async(command:any)=>{
    const input=command.input;
    if(command instanceof GetCommand)return {Item:structuredClone(rows.get(`${input.TableName}/${input.Key.id}`))};
    if(command instanceof BatchGetCommand)return {Responses:Object.fromEntries(Object.entries(input.RequestItems).map(([table,request]:[string,any])=>[table,request.Keys.map((key:any)=>structuredClone(rows.get(`${table}/${key.id}`))).filter(Boolean)]))};
    assert.ok(command instanceof TransactWriteCommand);
    const token=input.ClientRequestToken,payload=JSON.stringify(input.TransactItems);
    if(token&&committedTokens.has(token)){assert.equal(committedTokens.get(token),payload);return {};}
    state.transactions++;
    const staged=new Map(rows);
    // DynamoDB's transaction evaluates all conditions before exposing any writes.
    for(const op of input.TransactItems) {
      if(op.Update){const u=op.Update,current=staged.get(`${u.TableName}/${u.Key.id}`),v=u.ExpressionAttributeValues;
        if(u.TableName==='Candidates'){
          if(current?.state!==(v[':applied']?'DONE':'PENDING')||current.updatedAt!==v[':version'])throw Object.assign(Error('candidate conflict'),{name:'TransactionCanceledException'});
          staged.set(`${u.TableName}/${u.Key.id}`,v[':applied']?applyInventoryUpdateExpression(current,u):{...current,state:v[':done'],result:v[':result'],updatedAt:v[':now']});continue;
        }
        if(!current||current.updatedAt!==v[':version']||current.quantity!==v[':quantity']||current.outboundBatchId||current.outboundArrivalBatchId)throw Object.assign(Error('conditional'),{name:'TransactionCanceledException'});
        const updated=applyInventoryUpdateExpression(current,u);staged.set(`${u.TableName}/${u.Key.id}`,updated);
      }else if(op.Put){if(op.Put.ConditionExpression&&staged.has(`${op.Put.TableName}/${op.Put.Item.id}`))throw Object.assign(Error('conditional'),{name:'TransactionCanceledException'});staged.set(`${op.Put.TableName}/${op.Put.Item.id}`,structuredClone(op.Put.Item));}
      else if(op.Delete)staged.delete(`${op.Delete.TableName}/${op.Delete.Key.id}`);
    }
    if(state.fail)throw Object.assign(Error('injected failure'),{name:'TransactionCanceledException'});
    rows=staged;
    if(token)committedTokens.set(token,payload);
    if(state.lost)throw Object.assign(Error('lost response'),{name:'TimeoutError'});
    return {};
  }} as unknown as DynamoDBDocumentClient;
  const run=createSoldOutService({db,table:x=>x,categories:async()=>[{id:'active',name:'販売中'},{id:'sold',name:'売り切れ'},{id:'other',name:'業者間'}],nextSku:async()=>`NEW-${randomUUID()}`,now:()=>time,copyPhotos:async(row,child)=>{state.copies++;if(state.photoFailure)throw Error('copy failed');return (row.images as Record<string,unknown>[]).map((image:any)=>({...image,storageKey:`inventory/${child}/${image.type}.jpg`}));},discardPhotos:async()=>{state.deleted++;},...(withCandidate?{saleCommit:(result:any,now:string)=>createCandidateStore(db,'Candidates').commit(candidate,'actor',result,now)}:{}),...overrides});
  const request:SoldOutRequest={inventoryId:id,mutationId:randomUUID(),expectedUpdatedAt:time,quantity:1,name:'売却分の商品名',saleEndDate:'2026-10-20',externalProductId:'sale-id',market:'直接取引',salePrice:5000};
  if(withCandidate){request.sourceCandidateId=candidate.id;request.saleCommission=0;}
  return {source,state,run,request,candidate,db,get:(key:string)=>rows.get(`Inventory/${key}`),inventory:()=>[...rows].filter(([k])=>k.startsWith('Inventory/')).map(([,v])=>v),rows:()=>rows};
}
test('wholesale writer records saved totals for unit, set and legacy input in split and full sales',async()=>{
 for(const quantity of [2,5])for(const mode of ['UNIT','SET','LEGACY'] as const){
  const physical=mode==='SET'?quantity*2:quantity;
  const f=fixture(physical===10?10:5);
  const pricing=mode==='LEGACY'?undefined:{mode,units:quantity,itemsPerUnit:mode==='SET'?2:1,unitPrice:17944,unitCommission:100};
  const amounts=pricing?saleAmounts(pricing):{quantity:physical,salePrice:17944,saleCommission:100};
  const result=await f.run({...f.request,...amounts,pricing,market:'リステージ業者間'},'actor');
  const sold=f.get(result.soldId),custom=JSON.parse(sold.customFields);
  assert.deepEqual(custom.__belloWholesaleAmounts,{version:1,saleBasis:'total',costBasis:'total',soldQuantity:physical});
  assert.deepEqual(wholesaleFact(sold),{market:'リステージ業者間',sales:amounts.salePrice!-amounts.saleCommission!,cost:1234*physical});
 }
});

test('Yahoo payment settlement tolerates only category order changes, not missing or added categories',async()=>{
 for(const [categories,allowed] of [[['other','active'],true],[['active'],false],[['active','other','extra'],false]] as const){
  const candidateId='a'.repeat(64),auctionId='sale-id';
  const f=fixture(3,false,{yahooPayment:{candidateId,auctionId,waiting:false,paidAt:'2026-10-24T01:00:00.000Z'},settlingYahooPayment:true});
  const request={...f.request,market:'ヤフオク',sourceCandidateId:candidateId,saleCommission:0};
  const marker={state:'WAITING',quantityDeferred:true,candidateId,auctionId,sourceQuantity:3,sourceMarket:f.source.market,sourceExternalProductId:f.source.externalProductId,beforeCategoryIds:['active','other'],waitingCategoryIds:['active','other'],request};
  f.rows().set('Inventory/'+f.source.id,{...f.source,categoryId:categories[0],categoryIds:[...categories],customFields:JSON.stringify({__belloYahooPayment:marker})});
  if(allowed){
   const result=await f.run(request,'actor');assert.equal(result.remainingQuantity,2);assert.equal(f.get(result.soldId).quantity,1);assert.equal(f.get(result.sourceId).quantity,2);
   assert.deepEqual(f.get(result.soldId).categoryIds,['other','sold']);assert.equal(JSON.parse(f.get(result.soldId).customFields).__belloYahooPayment.state,'APPLIED');
   assert.deepEqual(await f.run(request,'actor'),result);assert.equal(f.state.transactions,1);
  }else{
   await assert.rejects(()=>f.run(request,'actor'),/入金待ちの商品情報が変更/);assert.equal(f.state.transactions,0);assert.equal(f.state.copies,0);assert.equal(f.get(f.source.id).quantity,3);
  }
 }
});

for(const [available,sold] of [[1,1],[5,2],[5,5],[10,1]])test(`${available}→${sold}: quantities, split identity, values and photos`,async()=>{
  const f=fixture(available),result=await f.run({...f.request,quantity:sold},'actor');
  const product=f.get(result.soldId);assert.equal(product.quantity,sold);assert.equal(product.name,f.request.name);assert.equal(product.saleEndDate,'2026-10-20');assert.equal(product.market,'直接取引');assert.equal(product.salePrice,5000);assert.equal(product.externalProductId,'sale-id');assert.deepEqual(product.categoryIds,['other','sold']);
  assert.equal(f.inventory().reduce((sum,p)=>sum+p.quantity,0),available);
  assert.equal(product.barcode,'SHARED-CODE');assert.equal(product.locationId,'location');assert.equal(product.purchasePrice,1234*sold);assert.equal(product.transactionDate,'2026-09-01');assert.equal(product.counterpartyName,'仕入先');assert.equal(JSON.parse(product.customFields).seatDimensions,'40cm');
  if(sold<available){assert.notEqual(result.soldId,f.source.id);assert.notEqual(product.sku,f.source.sku);assert.equal(product.sourceSystem,'BELLO');assert.equal(product.sourceInventoryId,undefined);const remaining=f.get(f.source.id);for(const key of ['name','salePrice','market','externalProductId','categoryIds','images','purchasePrice','createdAt'])assert.deepEqual(remaining[key],f.source[key as keyof typeof f.source]);assert.equal(remaining.quantity,available-sold);assert.equal(product.images.length,2);assert.notEqual(product.images[0].storageKey,f.source.images[0].storageKey);assert.equal(product.images[1].type,'DAMAGE');assert.deepEqual(JSON.parse(remaining.customFields).__belloEditedFields,['note','quantity']);}
  else {assert.equal(result.soldId,f.source.id);assert.equal(f.inventory().length,1);assert.equal(f.state.copies,0);assert.deepEqual(product.images,f.source.images);}
  assert.ok(product.updatedAt>f.source.updatedAt);assert.ok(f.rows().has(`InventoryCategory/${result.soldId}:sold`));
});
test('over-quantity, zero, fraction, invalid date/price/market leave everything unchanged',async()=>{
  for(const fields of [{quantity:6},{quantity:0},{quantity:1.5},{saleEndDate:'2026-02-30'},{salePrice:-1},{salePrice:1.1},{market:'invalid'}]){const f=fixture();await assert.rejects(f.run({...f.request,...fields},'actor'));assert.deepEqual(f.get(f.source.id),f.source);assert.equal(f.state.transactions,0);assert.equal(f.state.copies,0);}
});
test('cancelled transaction rolls back both inventories and category/history writes',async()=>{const f=fixture();f.state.fail=true;await assert.rejects(f.run(f.request,'actor'));assert.deepEqual(f.get(f.source.id),f.source);assert.equal(f.inventory().length,1);assert.equal([...f.rows().keys()].some(k=>k.startsWith('InventoryHistory')),false);assert.equal(f.state.deleted,1);});
test('photo-copy failure leaves quantity unchanged',async()=>{const f=fixture();f.state.photoFailure=true;await assert.rejects(f.run(f.request,'actor'));assert.deepEqual(f.get(f.source.id),f.source);assert.equal(f.state.transactions,0);});
test('response lost after commit is reconciled, and retry never splits twice',async()=>{const f=fixture();f.state.lost=true;const first=await f.run(f.request,'actor'),second=await f.run(f.request,'actor');assert.deepEqual(first,second);assert.equal(f.inventory().length,2);assert.equal(f.state.transactions,1);});
test('simultaneous identical retries return one sale',async()=>{const f=fixture();const results=await Promise.all([f.run(f.request,'actor'),f.run(f.request,'actor')]);assert.deepEqual(results[0],results[1]);assert.equal(f.inventory().length,2);assert.equal(f.get(f.source.id).quantity,4);});
test('two terminals cannot sell against the same stale quantity',async()=>{const f=fixture();const results=await Promise.allSettled([f.run(f.request,'actor'),f.run({...f.request,mutationId:randomUUID()},'actor')]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(f.inventory().length,2);assert.equal(f.get(f.source.id).quantity,4);});
test('receipt cannot be reused for different values or another actor',async()=>{const f=fixture();await f.run(f.request,'actor');await assert.rejects(f.run({...f.request,salePrice:2},'actor'));await assert.rejects(f.run(f.request,'other'));assert.equal(f.inventory().length,2);});
test('all-sale cannot be applied again with a fresh command',async()=>{const f=fixture(1);await f.run(f.request,'actor');await assert.rejects(f.run({...f.request,mutationId:randomUUID(),expectedUpdatedAt:f.get(f.source.id).updatedAt},'actor'));assert.equal(f.inventory().length,1);});
test('JST day boundary',()=>{assert.equal(japanToday(new Date('2026-10-23T15:00:00Z')),'2026-10-24');});
test('stock count changes only inside memo; preserve memo text, units, set count and dimensions',()=>{
 assert.equal(stockCountTitle('【濃い：在庫５脚・補修】椅子【2点セット】幅50cm',3),'【濃い：在庫3脚・補修】椅子【2点セット】幅50cm');
 assert.equal(stockCountTitle('【在庫： 10】棚【撮影済み】',9),'【在庫： 9】棚【撮影済み】');
 assert.equal(stockCountTitle('在庫10の棚【補修待ち】',2),'在庫10の棚【補修待ち】');
});
test('5→2 sale atomically records remaining title 3 and sold title 2, without touching other notes',async()=>{
 const f=fixture();f.get(f.source.id).name='【濃い：在庫5】椅子【補修済み】';
 const request={...f.request,quantity:2,name:'【濃い：在庫5】椅子（売却分）【補修済み】'};
 const r=await f.run(request,'actor');
 assert.equal(f.get(f.source.id).name,'【濃い：在庫3】椅子【補修済み】');
 assert.equal(f.get(r.soldId).name,'【濃い：在庫2】椅子（売却分）【補修済み】');
 assert.equal(f.get(f.source.id).quantity,3);assert.equal(f.get(r.soldId).quantity,2);
 assert.ok(JSON.parse(f.get(f.source.id).customFields).__belloEditedFields.includes('name'));
 await f.run(request,'actor');assert.equal(f.get(f.source.id).name,'【濃い：在庫3】椅子【補修済み】');
});
test('failed sale preserves original stock count title and quantity',async()=>{
 const f=fixture();f.get(f.source.id).name='【在庫5】椅子';f.state.fail=true;
 await assert.rejects(f.run({...f.request,quantity:2},'actor'));
 assert.equal(f.get(f.source.id).name,'【在庫5】椅子');assert.equal(f.get(f.source.id).quantity,5);
});
test('purchase candidate and sale split commit atomically with commission',async()=>{const f=fixture(5,true);const r=await f.run({...f.request,quantity:2,saleCommission:1320},'actor');assert.equal(f.get(f.source.id).quantity,3);assert.equal(f.get(r.soldId).quantity,2);assert.equal(f.get(r.soldId).saleCommission,1320);assert.equal(f.get(f.source.id).saleCommission,undefined);assert.equal(f.rows().get('Candidates/'+f.candidate.id).state,'DONE');});
test('deleted candidate rejects sale without quantity/history changes',async()=>{const f=fixture(5,true);f.rows().get('Candidates/'+f.candidate.id).state='DELETED';await assert.rejects(f.run(f.request,'actor'));assert.deepEqual(f.get(f.source.id),f.source);assert.equal(f.inventory().length,1);});
test('candidate transaction failure leaves both candidate and inventory unchanged',async()=>{const f=fixture(5,true);f.state.fail=true;await assert.rejects(f.run(f.request,'actor'));assert.equal(f.rows().get('Candidates/'+f.candidate.id).state,'PENDING');assert.deepEqual(f.get(f.source.id),f.source);});
test('lost candidate confirmation response and double click return only one split',async()=>{const f=fixture(5,true);f.state.lost=true;const r=await f.run(f.request,'actor');assert.deepEqual(await f.run(f.request,'actor'),r);assert.equal(f.inventory().length,2);assert.equal(f.rows().get('Candidates/'+f.candidate.id).state,'DONE');});

for(const [mode,units,itemsPerUnit,price,fee] of [['UNIT',2,1,10000,1000],['SET',1,2,20000,2000],['SET',2,2,20000,2000]] as const)test(`${mode} ${units} commercial units: physical stock and financial totals stay separate`,async()=>{
 const f=fixture(5,true),pricing:SalePricing={mode,units,itemsPerUnit,unitPrice:price,unitCommission:fee};
 const amounts=saleAmounts(pricing),request={...f.request,...amounts,pricing};
 const result=await f.run(request,'actor'),sold=f.get(result.soldId),remaining=f.get(result.sourceId);
 assert.equal(sold.quantity,units*itemsPerUnit);assert.equal(remaining.quantity,5-units*itemsPerUnit);
 assert.equal(sold.salePrice,price*units);assert.equal(sold.saleCommission,fee*units);
 assert.equal(sold.name,mode==='SET'?`【${itemsPerUnit}点セット】${request.name}`:request.name);
 assert.ok(!sold.categoryIds.includes('active'));assert.ok(sold.categoryIds.includes('sold'));
 assert.deepEqual(remaining.categoryIds,f.source.categoryIds);assert.equal(remaining.name,f.source.name);
 const records=f.inventory();assert.equal(summarizeSales(records,2026,10).totalSales,price*units);
 assert.equal(buildMonthlyAggregates(records)[0].totalSales,price*units);
 assert.equal(JSON.parse(sold.customFields).__belloSale.unitCommission,fee);
 assert.deepEqual(await f.run(request,'actor'),result);assert.equal(f.inventory().length,2);
});
test('set pricing rejects mismatched totals and over-stock without writes',async()=>{
 const f=fixture(5,true),pricing:SalePricing={mode:'SET',units:1,itemsPerUnit:2,unitPrice:15000,unitCommission:1500};
 await assert.rejects(f.run({...f.request,...saleAmounts(pricing),pricing,salePrice:30000},'actor'));
 await assert.rejects(f.run({...f.request,...saleAmounts({...pricing,units:3}),pricing:{...pricing,units:3}},'actor'));
 assert.equal(f.state.transactions,0);assert.deepEqual(f.get(f.source.id),f.source);
});

test('received shipping is one transaction amount on sold stock only, never revenue or expense',async()=>{
 const f=fixture(5,true);f.get(f.source.id).shippingCost=123;
 const pricing:SalePricing={mode:'SET',units:1,itemsPerUnit:2,unitPrice:34800,unitCommission:3479};
 const request={...f.request,...saleAmounts(pricing),pricing,market:'ヤフオク',saleShippingReceived:3260};
 const result=await f.run(request,'actor'),sold=f.get(result.soldId),source=f.get(f.source.id);
 assert.equal(sold.salePrice,34800);assert.equal(sold.saleCommission,3479);assert.equal(sold.shippingCost,123);
 assert.equal(JSON.parse(sold.customFields).__belloSale.shippingReceived,3260);
 assert.equal(JSON.parse(source.customFields).__belloSale,undefined);assert.equal(source.quantity,3);
 assert.deepEqual(await f.run(request,'actor'),result);assert.equal(f.state.transactions,1);
 await assert.rejects(f.run({...request,saleShippingReceived:3261},'actor'));
});
test('invalid shipping fails before any mutation; zero and unknown remain distinct',async()=>{
 for(const shipping of [-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1]){const f=fixture();await assert.rejects(f.run({...f.request,saleShippingReceived:shipping},'actor'));assert.equal(f.state.transactions,0);}
 for(const shipping of [0,null]){const f=fixture(1);const r=await f.run({...f.request,saleShippingReceived:shipping},'actor');assert.equal(JSON.parse(f.get(r.soldId).customFields).__belloSale.shippingReceived,shipping);}
});

import {importedStockTitle,STOCK_TITLE_META} from '../lib/inventory/managedStockTitle';
for(const [market,prefix] of [['ベイス','【BASE】'],['ヤフオク','【ヤフオク】'],['メルカリSHOP','【メルカリショップ】']])for(const quantity of [1,5])test(`notification ${market} ${quantity}: prefix sold page only; preserve durable receipt`,async()=>{
 const f=fixture(quantity,true),title=importedStockTitle('【検品】椅子',quantity,'脚','RESTAGE');f.rows().set('Inventory/'+f.source.id,{...f.source,name:title.name,customFields:JSON.stringify({[STOCK_TITLE_META]:title.metadata})});
 const request={...f.request,name:title.name,market,quantity:1};const result=await f.run(request,'actor'),sold=f.get(result.soldId);
 assert.equal(sold.name,prefix+'【検品】椅子');assert.equal(JSON.parse(sold.customFields)[STOCK_TITLE_META].prefix,prefix);assert.equal(JSON.parse(sold.customFields).__belloSale.sourceInventoryId,f.source.id);
 if(quantity>1){assert.equal(f.get(result.sourceId).name,'【在庫4】【検品】椅子');assert.ok(!f.get(result.sourceId).name.includes(prefix));}
 assert.deepEqual(await f.run(request,'actor'),result);assert.equal(f.state.transactions,1);const history=[...f.rows().values()].find((x:any)=>x.fieldName==='売却登録');assert.equal(JSON.parse(history.newValue).changes.name,sold.name);
});
test('仕入れ管理接頭辞を売却5→3+2に反映し、社内メモと数量履歴を保持',async()=>{const f=fixture(5),title=importedStockTitle('【検品】椅子',5,'脚','RESTAGE');f.rows().set('Inventory/'+f.source.id,{...f.source,name:title.name,customFields:JSON.stringify({[STOCK_TITLE_META]:title.metadata})});const result=await f.run({...f.request,quantity:2,name:title.name},'actor');assert.equal(f.get(result.sourceId).name,'【在庫3】【検品】椅子');assert.equal(f.get(result.soldId).name,'【在庫2】【検品】椅子');const history=[...f.rows().values()].find((x:any)=>x.fieldName==='売却登録');assert.equal(JSON.parse(history.newValue).changes.name,f.get(result.soldId).name);assert.equal(JSON.parse(history.newValue).remainingName,f.get(result.sourceId).name);});

for(const available of [1,4])test('unpaid Yahoo '+available+': partial isolates sold stock, full keeps deferred compatibility',async()=>{
 const candidateId='a'.repeat(64),auctionId='g1247424811';
 const f=fixture(available,false,{categories:async()=>[{id:'active',name:'販売中'},{id:'sold',name:'売り切れ'},{id:'other',name:'業者間'},{id:'unpaid',name:'入金待ち'}],yahooPayment:{candidateId,auctionId,waiting:true}});
 f.rows().set('Category/unpaid',{id:'unpaid'});
 const request={...f.request,market:'ヤフオク',externalProductId:auctionId,sourceCandidateId:candidateId,saleCommission:0};
 const r=await f.run(request,'actor'),sold=f.get(r.soldId),source=f.get(f.source.id);
 assert.equal(sold.saleEndDate,null);assert.equal(JSON.parse(sold.customFields).__belloYahooPayment.state,'WAITING');
 assert.deepEqual(sold.categoryIds,['other','sold','unpaid']);
 if(available>1){assert.notEqual(r.soldId,r.sourceId);assert.equal(r.quantityDeferred,undefined);assert.equal(source.quantity,3);assert.equal(sold.quantity,1);assert.deepEqual(source.categoryIds,['active','other']);assert.equal(JSON.parse(source.customFields).__belloYahooPayment,undefined);assert.equal(f.state.copies,1);assert.equal(JSON.parse(sold.customFields).__belloSale.sourceInventoryId,r.sourceId);}
 else {assert.equal(r.soldId,r.sourceId);assert.equal(r.quantityDeferred,true);assert.equal(f.state.copies,0);}
 assert.deepEqual(await f.run(request,'actor'),r);assert.equal(f.state.transactions,1);
});

test('unpaid partial pays child only once, preserving remaining three and payment queue identity',async()=>{
 const candidateId='a'.repeat(64),auctionId='g1247424811';
 const f=fixture(4,false,{categories:async()=>[{id:'active',name:'販売中'},{id:'sold',name:'売り切れ'},{id:'other',name:'業者間'},{id:'unpaid',name:'入金待ち'}],yahooPayment:{candidateId,auctionId,waiting:true}});
 f.rows().set('Category/unpaid',{id:'unpaid',name:'入金待ち'});f.rows().set('Category/sold',{id:'sold',name:'売り切れ'});f.rows().set('Category/other',{id:'other',name:'業者間'});
 const r=await f.run({...f.request,market:'ヤフオク',externalProductId:auctionId,sourceCandidateId:candidateId,saleCommission:0},'actor');
 const candidate={id:candidateId,state:'DONE',source:'GMAIL',channel:'YAHOO',identifierType:'AUCTION',orderId:auctionId,updatedAt:r.updatedAt,yahooPaymentState:'WAITING',result:r};
 f.rows().set('Candidates/'+candidateId,candidate);
 const queue={id:yahooPaymentKey(candidateId),state:YAHOO_PAYMENT_QUEUE_STATE,candidateId,auctionId,receivedAt:r.updatedAt,...r};f.rows().set('Candidates/'+queue.id,queue);
 const reconciler=createYahooPaymentReconciler(f.db,'Candidates',x=>x);
 assert.equal(await reconciler.settle(queue),'waiting');
 f.rows().set('Candidates/'+candidateId,{...candidate,yahooPaymentNotice:{receivedAt:'2026-12-06T01:00:00.000Z'}});
 const remaining=structuredClone(f.get(r.sourceId));assert.equal(await reconciler.settle(queue),'applied');
 assert.deepEqual(f.get(r.sourceId),remaining);assert.equal(f.get(r.sourceId).quantity,3);assert.equal(f.get(r.soldId).quantity,1);assert.equal(f.get(r.soldId).saleEndDate,'2026-12-06');assert.deepEqual(f.get(r.soldId).categoryIds,['other','sold']);assert.equal(f.rows().has('Candidates/'+queue.id),false);
 assert.equal(f.rows().get('Candidates/'+candidateId).saleDate,'2026-12-06');assert.equal(await reconciler.settle(queue),'skipped');assert.equal(f.state.transactions,2);
});

test('new full unpaid Yahoo reservation clears inherited fees and audits them while preserving stock and other metadata',async()=>{
 const candidateId='a'.repeat(64),auctionId='g1247424811';
 const f=fixture(2,false,{categories:async()=>[{id:'active',name:'販売中'},{id:'sold',name:'売り切れ'},{id:'other',name:'業者間'},{id:'unpaid',name:'入金待ち'}],yahooPayment:{candidateId,auctionId,waiting:true}});
 f.rows().set('Category/unpaid',{id:'unpaid'});
 const oldSale={unitCommission:999,commissionTotal:1998,shippingReceived:3260,unitPrice:10000,privateExtension:'preserve'};
 const original={...f.source,saleCommission:1998,customFields:JSON.stringify({...JSON.parse(f.source.customFields),__belloSale:oldSale})};
 f.rows().set('Inventory/'+f.source.id,structuredClone(original));
 const pricing:SalePricing={mode:'UNIT',units:2,itemsPerUnit:1,unitPrice:10000,unitCommission:999};
 const request={...f.request,...saleAmounts(pricing),pricing,market:'ヤフオク',externalProductId:auctionId,sourceCandidateId:candidateId};
 const result=await f.run(request,'actor'),saved=f.get(result.soldId),custom=JSON.parse(saved.customFields);
 assert.equal(result.quantityDeferred,true);assert.equal(saved.saleCommission,null);
 assert.deepEqual(custom.__belloSale,{...oldSale,unitCommission:null,commissionTotal:null});
 assert.equal(custom.__belloYahooPayment.request.saleCommission,null);assert.equal(custom.__belloYahooPayment.request.pricing.unitCommission,null);
 for(const key of ['quantity','name','salePrice','images','note','market','externalProductId'] as const)assert.deepEqual(saved[key],original[key]);
 assert.equal(custom.seatDimensions,'40cm');assert(custom.__belloEditedFields.includes('saleCommission'));
 const history=f.rows().get('InventoryHistory/YAHOO_RESERVATION:'+request.mutationId);
 assert.equal(JSON.parse(history.oldValue).saleCommission,1998);assert.deepEqual(JSON.parse(history.oldValue).sale,oldSale);
 assert.equal(JSON.parse(history.newValue).saleCommission,null);
 assert.deepEqual(await f.run(request,'actor'),result);assert.equal(f.state.transactions,1);
});

test('paid Yahoo registration preserves explicitly entered actual fee',async()=>{
 const candidateId='a'.repeat(64),auctionId='g1247424811';
 const f=fixture(1,false,{yahooPayment:{candidateId,auctionId,waiting:false,paidAt:'2026-12-06T01:00:00.000Z'}});
 const pricing:SalePricing={mode:'UNIT',units:1,itemsPerUnit:1,unitPrice:112000,unitCommission:11199};
 const result=await f.run({...f.request,...saleAmounts(pricing),pricing,market:'ヤフオク',externalProductId:auctionId,sourceCandidateId:candidateId},'actor');
 const saved=f.get(result.soldId),custom=JSON.parse(saved.customFields);
 assert.equal(saved.saleCommission,11199);assert.equal(custom.__belloSale.unitCommission,11199);assert.equal(custom.__belloSale.commissionTotal,11199);assert.equal(saved.saleEndDate,'2026-12-06');
});

test('payment replay of an archived deferred request cannot restore its estimated fee',async()=>{
 const candidateId='a'.repeat(64),auctionId='g1247424811';
 const categories=async()=>[{id:'active',name:'販売中'},{id:'sold',name:'売り切れ'},{id:'other',name:'業者間'},{id:'unpaid',name:'入金待ち'}];
 const f=fixture(1,false,{categories,yahooPayment:{candidateId,auctionId,waiting:true}});f.rows().set('Category/unpaid',{id:'unpaid'});
 const pricing:SalePricing={mode:'UNIT',units:1,itemsPerUnit:1,unitPrice:10000,unitCommission:null};
 const result=await f.run({...f.request,...saleAmounts(pricing),pricing,market:'ヤフオク',externalProductId:auctionId,sourceCandidateId:candidateId},'actor');
 const pending=f.get(result.sourceId),custom=JSON.parse(pending.customFields);
 custom.__belloYahooPayment.request.saleCommission=999;custom.__belloYahooPayment.request.pricing.unitCommission=999;
 pending.customFields=JSON.stringify(custom);
 const candidate={id:candidateId,state:'DONE',source:'GMAIL',channel:'YAHOO',identifierType:'AUCTION',orderId:auctionId,updatedAt:result.updatedAt,yahooPaymentState:'WAITING',yahooPaymentNotice:{receivedAt:'2026-12-06T01:00:00.000Z'},result};
 f.rows().set('Candidates/'+candidateId,candidate);
 const queue={id:yahooPaymentKey(candidateId),state:YAHOO_PAYMENT_QUEUE_STATE,candidateId,auctionId,receivedAt:result.updatedAt,...result};f.rows().set('Candidates/'+queue.id,queue);
 const reconcile=createYahooPaymentReconciler(f.db,'Candidates',x=>x,{categories,nextSku:async()=>'unused',copyPhotos:async()=>[],discardPhotos:async()=>{}});
 assert.equal(await reconcile.settle(queue),'applied');
 const paid=f.get(result.soldId),sale=JSON.parse(paid.customFields).__belloSale;
 assert.equal(paid.saleCommission,null);assert.equal(sale.unitCommission,null);assert.equal(sale.commissionTotal,null);assert.equal(paid.saleEndDate,'2026-12-06');
 assert.equal(await reconcile.settle(queue),'skipped');assert.equal(f.state.transactions,2);
});

test('full pending reservation clears prior fee fields while retaining stock and unrelated metadata',async()=>{
 const candidateId='a'.repeat(64),auctionId='g1247424811';
 const f=fixture(1,false,{categories:async()=>[{id:'active',name:'販売中'},{id:'sold',name:'売り切れ'},{id:'other',name:'業者間'},{id:'unpaid',name:'入金待ち'}],yahooPayment:{candidateId,auctionId,waiting:true}});f.rows().set('Category/unpaid',{id:'unpaid'});
 const source=f.get(f.source.id);source.saleCommission=499;source.customFields=JSON.stringify({seatDimensions:'40cm',__belloSale:{unitCommission:499,commissionTotal:499,shippingReceived:700,note:'preserve'}});
 const r=await f.run({...f.request,market:'ヤフオク',externalProductId:auctionId,sourceCandidateId:candidateId,saleCommission:499,pricing:{mode:'UNIT',units:1,itemsPerUnit:1,unitPrice:5000,unitCommission:499}},'actor');
 const sold=f.get(r.soldId),custom=JSON.parse(sold.customFields);assert.equal(sold.saleCommission,null);assert.equal(custom.__belloSale.unitCommission,null);assert.equal(custom.__belloSale.commissionTotal,null);assert.equal(custom.__belloSale.shippingReceived,700);assert.equal(custom.__belloSale.note,'preserve');assert.equal(custom.seatDimensions,'40cm');assert.equal(custom.__belloYahooPayment.request.saleCommission,null);assert.equal(custom.__belloYahooPayment.request.pricing.unitCommission,null);assert.equal(sold.quantity,1);assert.equal(sold.name,source.name);assert.equal(sold.salePrice,source.salePrice);
 const history=[...f.rows().values()].find((x:any)=>x.fieldName==='ヤフオク入金待ち登録');assert.equal(JSON.parse(history.oldValue).saleCommission,499);assert.equal(JSON.parse(history.newValue).saleCommission,null);
});
test('paid and manual Yahoo sales retain confirmed actual non-percentage fee',async()=>{
 for(const paid of [false,true]){
 const f=fixture(1,false,paid?{yahooPayment:{candidateId:'a'.repeat(64),auctionId:'g1247424811',waiting:false,paidAt:'2026-12-06T01:00:00.000Z'}}:{});
 const r=await f.run({...f.request,market:'ヤフオク',salePrice:112000,saleCommission:11199,externalProductId:'g1247424811',...(paid?{sourceCandidateId:'a'.repeat(64)}:{})},'actor');assert.equal(f.get(r.soldId).saleCommission,11199);
 }
});

test('13,200 unit cost becomes 26,400 sold total, 3,600 profit and 39,600 remaining value across sale routes',async()=>{
 for(const market of ['直接取引','ヤフオク','メルカリSHOP','ベイス','リステージ業者間'])for(const quantity of [2,5]){
  const f=fixture(5);f.get(f.source.id).purchasePrice=13200;
  const request={...f.request,market,quantity,salePrice:30000,saleCommission:0};
  const result=await f.run(request,'actor'),sold=f.get(result.soldId),remaining=f.get(result.sourceId);
  assert.equal(sold.purchasePrice,13200*quantity);assert.equal(sold.salePrice,30000);
  const custom=JSON.parse(sold.customFields);assert.deepEqual(custom.__belloPurchaseCost,{version:1,basis:'total',sourceUnitPrice:13200,soldQuantity:quantity});
  const rows=normalizedCapturedSalesRecords(f.inventory(),'2026-12-16T00:00:00Z');
  const summary=summarizeSales(rows,2026,10),aggregate=buildMonthlyAggregates(rows)[0];
  assert.equal(summary.totalCost,13200*quantity);assert.equal(summary.totalProfit,30000-13200*quantity);assert.equal(aggregate.totalCost,summary.totalCost);assert.equal(aggregate.totalProfit,summary.totalProfit);
  const value=buildInventoryValue(f.inventory(),[{id:'active',name:'販売中'},{id:'sold',name:'売り切れ'},{id:'other',name:'業者間'}],'2026-12-16T00:00:00Z');
  assert.equal(value.total,13200*(5-quantity));assert.equal(value.excluded.find(e=>e.label==='売り切れ')!.amount,13200*quantity);
  if(quantity<5){assert.equal(remaining.purchasePrice,13200);assert.equal(remaining.quantity,3);assert.equal(JSON.parse(remaining.customFields).__belloPurchaseCost,undefined);}
  if(market==='リステージ業者間')assert.equal(wholesaleFact(sold)!.cost,13200*quantity);
  assert.deepEqual(await f.run(request,'actor'),result);assert.equal(f.state.transactions,1);assert.equal(f.get(result.soldId).purchasePrice,13200*quantity);
 }
});

test('full sold total keeps acquisition unit cost and later manual sold cost edits remain total',async()=>{
 const f=fixture(5);const source=f.get(f.source.id);source.purchasePrice=13200;source.transactionType="買受";delete source.dailyPurchaseTotal;
 const result=await f.run({...f.request,quantity:5,market:'リステージ業者間'},'actor'),sold=f.get(result.soldId);
 const lot=manualAcquisitionLot(sold,JSON.parse(sold.customFields),'2026-12-16T00:00:00Z');assert.equal(lot!.costTotal,66000);
 const ledger=buildUsedGoodsLedger(f.inventory(),2026);assert.equal(ledger.rows.find(r=>r.direction==='受入れ')!.unitPrice,13200);
 sold.purchasePrice=60000;
 assert.equal(wholesaleFact(sold)!.cost,60000);assert.equal(summarizeSales(normalizedCapturedSalesRecords([sold],'2026-12-16T00:00:00Z'),2026,10).totalCost,60000);
 assert.equal(manualAcquisitionLot(sold,JSON.parse(sold.customFields),'2026-12-16T00:00:00Z')!.costTotal,66000);
});

test('unmarked historical MAGIS total and explicit historical wholesale totals never multiply from quantity',()=>{
 const legacy={id:'magis',sku:'MAGIS',name:'MAGIS5',quantity:5,saleEndDate:'2026-12-05',purchasePrice:66000,salePrice:21533,market:'リステージ業者間'};
 const rows=normalizedCapturedSalesRecords([legacy],'2026-12-16T00:00:00Z');assert.equal(summarizeSales(rows,2026,12).totalCost,66000);assert.equal(summarizeSales(rows,2026,12).totalProfit,-44467);
 assert.equal(wholesaleFact(legacy)!.cost,66000);
 assert.equal(wholesaleFact({...legacy,customFields:{__belloWholesaleAmounts:{version:1,saleBasis:'total',costBasis:'total',soldQuantity:5}}})!.cost,66000);
 assert.equal(wholesaleFact({...legacy,purchasePrice:13200,customFields:{__belloWholesaleAmounts:{version:1,saleBasis:'total',costBasis:'unit',soldQuantity:5}}})!.cost,66000);
});

test('unknown and zero cost remain distinct; overflow fails before photos or writes',async()=>{
 for(const cost of [null,0]){const f=fixture(5);f.get(f.source.id).purchasePrice=cost;const result=await f.run({...f.request,quantity:2},'actor');assert.equal(f.get(result.soldId).purchasePrice,cost);assert.equal(JSON.parse(f.get(result.soldId).customFields).__belloPurchaseCost.sourceUnitPrice,cost);}
 const f=fixture(5);f.get(f.source.id).purchasePrice=Number.MAX_SAFE_INTEGER;await assert.rejects(()=>f.run({...f.request,quantity:2},'actor'),/仕入総額/);assert.equal(f.state.transactions,0);assert.equal(f.state.copies,0);
});

test('Yahoo multi-item partial and deferred full payment extend unit cost once, preserving manual total edits',async()=>{
 for(const quantity of [2,5]){
  const candidateId='a'.repeat(64),auctionId='g1247424811',categories=async()=>[{id:'active',name:'販売中'},{id:'sold',name:'売り切れ'},{id:'other',name:'業者間'},{id:'unpaid',name:'入金待ち'}];
  const f=fixture(5,false,{categories,yahooPayment:{candidateId,auctionId,waiting:true}});f.get(f.source.id).purchasePrice=13200;
  for(const category of await categories())f.rows().set('Category/'+category.id,category);
  const result=await f.run({...f.request,quantity,market:'ヤフオク',externalProductId:auctionId,sourceCandidateId:candidateId,salePrice:30000,saleCommission:0},'actor');
  const pending=f.get(result.soldId);assert.equal(pending.purchasePrice,quantity===5?13200:26400);
  if(quantity===2)pending.purchasePrice=25000; // Staff correction is a total, including on payment replay.
  const candidate={id:candidateId,state:'DONE',source:'GMAIL',channel:'YAHOO',identifierType:'AUCTION',orderId:auctionId,updatedAt:result.updatedAt,yahooPaymentState:'WAITING',result,yahooPaymentNotice:{receivedAt:'2026-12-06T01:00:00.000Z'}};
  f.rows().set('Candidates/'+candidateId,candidate);
  const queue={id:yahooPaymentKey(candidateId),state:YAHOO_PAYMENT_QUEUE_STATE,candidateId,auctionId,receivedAt:result.updatedAt,...result};f.rows().set('Candidates/'+queue.id,queue);
  const reconciler=createYahooPaymentReconciler(f.db,'Candidates',x=>x,{categories,nextSku:async()=>'unused',copyPhotos:async()=>[],discardPhotos:async()=>{}});
  assert.equal(await reconciler.settle(queue),'applied');const paid=f.get(result.soldId);
  assert.equal(paid.purchasePrice,quantity===5?66000:25000);assert.equal(JSON.parse(paid.customFields).__belloPurchaseCost.basis,'total');
  if(quantity===2){assert.equal(f.get(result.sourceId).purchasePrice,13200);assert.equal(f.get(result.sourceId).quantity,3);}
  assert.equal(await reconciler.settle(queue),'skipped');assert.equal(f.get(result.soldId).purchasePrice,paid.purchasePrice);assert.equal(f.state.transactions,2);
 }
});

test('a reclassified marked-total sale cannot create a new full Yahoo waiting reservation',async()=>{
 const f=fixture(2,false,{categories:async()=>[{id:'active',name:'販売中'},{id:'sold',name:'売り切れ'},{id:'other',name:'業者間'},{id:'unpaid',name:'入金待ち'}],yahooPayment:{candidateId:'a'.repeat(64),auctionId:'g1247424811',waiting:true}});
 f.get(f.source.id).customFields=JSON.stringify({__belloPurchaseCost:{version:1,basis:'total',sourceUnitPrice:1234,soldQuantity:2}});
 await assert.rejects(()=>f.run({...f.request,quantity:2,market:'ヤフオク',externalProductId:'g1247424811',sourceCandidateId:'a'.repeat(64),saleCommission:null},'actor'),/仕入価格は売却総額/);
 assert.equal(f.state.transactions,0);assert.equal(f.state.copies,0);
});
