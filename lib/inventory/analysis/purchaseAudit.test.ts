import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildAnalysis} from './aggregate';
import {queryAnalysis} from './query';
import {fixtureInventory,fixtureLot,analysisFixtureWorkflow} from './fixtures';
import {dailyPurchaseRequest,dailyPurchaseResult} from '../analysisUi/dailyPurchase';
import {ANALYSIS_INVENTORY_PROJECTION,makeAnalysisManifest,parseAnalysisManifest,parseAnalysisShard,decodePurchaseAudit} from './publicationFormat';
import type {AnalysisBuild,AnalysisSource} from './types';
import {loadAnalysis} from './reader';
const asOf='2026-12-30T14:33:18.625Z';
const workflows=[...analysisFixtureWorkflow,{id:'office',name:'事務所備品'}];
const build=(rows:AnalysisSource[])=>buildAnalysis(rows,workflows,[],asOf,asOf);
function daily(b:AnalysisBuild){const r=queryAnalysis(b,dailyPurchaseRequest('2026-12'));assert.equal(r.status,'ok');if(r.status!=='ok')throw Error('result');return r;}
function restage(id:string,date:string,hammerPrice:number,quantity:number,isBundle=true,extra:Partial<AnalysisSource>={}) {
  return fixtureInventory(id,999,999999,{transactionDate:date,transactionType:'買受',counterpartyName:'リステージオークション',customFields:{__restageImport:{date,goodsId:id,hammerPrice,quantity,isBundle}},...extra});
}
function ledger(id:string,date:string,total:number|null,quantity:number,extra:Partial<AnalysisSource>={}){
  return fixtureInventory(id,123,26525,{transactionDate:date,transactionType:'買受',counterpartyName:'リステージオークション',dailyPurchaseTotal:total,purchaseQuantity:quantity,sourceSystem:'ZAICO',sourceInventoryId:id,...extra});
}

test('12/11 complete original lots override two unlinked ledger copies, independent of stock and scan order',()=>{
  const specs:[string,number,number][]=[['186886',3750,1],['186184',32000,2],['185863',81250,3],['185861',51250,2],['186178',65250,9]];
  const rows=specs.map(([id,price,q])=>restage(id,'2026-12-11',price,q,true,{dailyPurchaseTotal:277398,purchaseQuantity:17}));
  rows.push(ledger('76615739','2026-12-11',277398,17),ledger('76579923','2026-12-11',277398,17));
  const before=JSON.stringify(rows), b=build(rows), result=daily(b);
  assert.equal(result.acquisitionDaily!.total!.amount,277398);
  assert.equal(result.acquisitionDaily!.total!.quantity,17);
  assert.equal(result.acquisitionDaily!.points[0].lots,5);
  assert.match(b.purchaseAudit![0].basis,/完全一致/);
  assert.equal(JSON.stringify(rows),before);
  assert.deepEqual(build([...rows].reverse()).purchaseAudit,b.purchaseAudit);
});

test('12/25 partial original provenance counts day once and separates office equipment and Cassina',()=>{
  // Partial synthetic receipt fixtures, not a reconstruction of the nine live memos.
  const date='2026-12-25';
  const rows=[restage('188107',date,5350,1,true,{categoryId:'office',dailyPurchaseTotal:308702,purchaseQuantity:31}),restage('187494',date,6750,1,true,{categoryId:'office',dailyPurchaseTotal:308702,purchaseQuantity:31})];
  for(let i=0;i<9;i++)rows.push(ledger('synthetic-legacy-'+i,date,308702,31,{adminMemo:`リステージ 商品ID:${900000+i} 出品番号:1\n開催日:${date}／落札価格:1000円／表示数量:1脚\n購入単価:1000×1.188（1円未満四捨五入）`}));
  rows.push(fixtureInventory('Cassina',0,19599,{transactionDate:date,transactionType:'買受',purchaseQuantity:1,counterpartyName:'メルカリ'}));
  const b=build(rows), r=daily(b).acquisitionDaily!;
  assert.equal(r.audit!.reduce((s,e)=>s+(e.amount??0),0),328301);
  assert.equal(r.audit!.reduce((s,e)=>s+(e.quantity??0),0),32);
  assert.equal(r.total!.amount,313926);assert.equal(r.total!.quantity,30);
  const day=r.audit!.find(e=>e.supplier==='リステージオークション')!;
  assert.equal(day.otherAmount,14375);assert.equal(day.otherQuantity,2);assert.equal(day.lots,null);
  assert.equal(r.points[0].unknownLots,1);
  assert.equal(b.acquisitions.find(f=>f.inventoryId==='synthetic-legacy-0')?.quantity,1);
});

test('12/04 unchanged complete receipts; 12/18 dated memo receipts recovered without stock quantity',()=>{
  const rows=[1000,2000,3000,4000,49500].map((p,i)=>restage('synthetic-dec04-'+i,'2026-12-04',p,1,true,{dailyPurchaseTotal:70686,purchaseQuantity:5}));
  for(const [id,p,q] of [['187581',17250,1],['187328',5500,1],['187511',15250,2],['187341',3000,6]] as const)rows.push(ledger(id,'2026-12-18',null,1,{dailyPurchaseTotal:null,adminMemo:`リステージ 商品ID:${id} 出品番号:1\n開催日:2026-12-18／落札価格:${p}円／表示数量:${q}点\n購入単価:${p}×1.188（1円未満四捨五入）`}));
  const r=daily(build(rows)).acquisitionDaily!;
  assert.equal(r.points[0].amount,70686);assert.equal(r.points[0].quantity,5);
  assert.equal(r.points[1].amount,84645);assert.equal(r.points[1].quantity,10);
});

test('conflicting daily totals, original costs or quantities and missing provenance remain unknown',()=>{
  const date='2026-12-14';
  for(const rows of [
    [ledger('a',date,53300,5),ledger('b',date,53300,5)],
    [restage('a',date,1000,1,true,{dailyPurchaseTotal:53300,purchaseQuantity:5}),ledger('b',date,63875,5)],
    [restage('a',date,100000,1,true,{dailyPurchaseTotal:53300,purchaseQuantity:5}),ledger('b',date,53300,5)],
    [ledger('a',date,53300,5,{counterpartyName:'ACTUS'}),ledger('b',date,53300,5,{counterpartyName:'ACTUS'})],
  ]) {
    const r=daily(build(rows)).acquisitionDaily!;
    assert.equal(r.total!.unknownAmount,1);assert.equal(r.audit![0].merchandiseAmount,null);
  }
});

test('same-price separate original transactions survive; duplicate IDs conflict; mixed supplier-day is unresolved',()=>{
  const date='2026-12-02';
  assert.equal(daily(build([restage('a',date,1000,1),restage('b',date,1000,1)])).acquisitionDaily!.total!.amount,2376);
  assert.equal(daily(build([restage('a',date,1000,1),{...restage('a',date,2000,1),id:'copy'}])).acquisitionDaily!.total!.unknownAmount,1);
  const rows=[fixtureInventory('raw',3,26217,{transactionDate:date,transactionType:'買受',dailyPurchaseTotal:78650,purchaseQuantity:3,counterpartyName:'トレファク'}),fixtureInventory('original',0,26217,{transactionDate:date,counterpartyName:'トレファク',customFields:{__trefacImport:{account:'test',goodsId:'5815449',soldAt:date+'T01:00:00Z',quantity:3,purchaseTotal:78650}}})];
  const r=daily(build(rows)).acquisitionDaily!;
  assert.equal(r.total!.records,1);assert.equal(r.total!.unknownAmount,1);assert.equal(r.audit![0].inventoryIds.length,2);
});

test('split, sold-out roots, unknown quantity, zero, refunds, bad dates and founding records',()=>{
  const root=restage('root','2026-12-04',1000,2,false,{quantity:0,categoryId:'sold'});
  const rows=[root,{...root,id:'child',customFields:{...(root.customFields as object),__belloStockSplit:{sourceInventoryId:'root',mutationId:'one',operation:'SOLD_OUT'}}},
    fixtureInventory('unknown',1000,1000,{transactionDate:'2026-12-03',transactionType:'買受'}),
    fixtureInventory('zero',0,0,{transactionDate:'2026-12-03',transactionType:'買受',purchaseQuantity:1}),
    fixtureInventory('no-date',999,9999,{purchaseQuantity:3610}),fixtureInventory('bad-date',1,1,{transactionDate:'2026-12-99'}),
    ledger('lost-source','2026-12-05',null,17,{dailyPurchaseTotal:null})];
  const b=buildAnalysis(rows,workflows,[fixtureLot('refund','2026-12-06',1,1188,{operation:'return',originalLotId:'RESTAGE:2026-12-04%23root'})],asOf,asOf);
  const r=daily(b).acquisitionDaily!;
  assert.equal(r.audit!.filter(e=>e.inventoryIds.includes('child'))[0].status,'excluded');
  assert.ok(!r.audit!.some(e=>e.inventoryIds.includes('no-date')||e.inventoryIds.includes('bad-date')));
  assert.equal(r.audit!.find(e=>e.inventoryIds.includes('lost-source'))!.amount,null);
  assert.equal(r.total!.amount,1188);assert.equal(r.total!.unknownAmount,2);
});

test('scheduled/rebuild projection and immutable manifest preserve audit; v1 UI rejected',()=>{
  for(const field of ['dailyPurchaseTotal','counterpartyName','usedGoodsItemType','adminMemo','note','barcode'])assert.ok(ANALYSIS_INVENTORY_PROJECTION.split(', ').includes(field));
  const b=build([restage('one','2026-12-04',1000,1)]);
  const {manifest,shards}=makeAnalysisManifest(b), header=parseAnalysisManifest(JSON.stringify(manifest),asOf).header;
  const loaded={...header,purchaseAudit:decodePurchaseAudit(header),inventory:[],sales:[],retailReference:[],acquisitions:manifest.targets.acquisitions.flatMap((d,i)=>parseAnalysisShard(shards.find(s=>s.id.endsWith(':acquisitions:'+i))!.json,d))};
  assert.deepEqual(daily(loaded).acquisitionDaily,daily(b).acquisitionDaily);
  const old=daily(b);old.metadata.acquisitionDailyVersion=1;
  assert.equal(dailyPurchaseResult('2026-12',old).status,'missing');
});

test('shipping is included once for original lots and manual purchases; unallocated daily freight is unresolved',()=>{
  const date='2026-12-10';
  const rows=[restage('freight',date,1000,1,true,{shippingCost:300}),fixtureInventory('manual',0,1000,{transactionDate:date,transactionType:'買受',purchaseQuantity:2,shippingCost:300}),fixtureInventory('yahoo',0,1300,{transactionDate:date,shippingCost:300,customFields:{__yahooPurchaseImport:{auctionId:'one',date,quantity:1,itemTotal:1000,shipping:300}}})];
  assert.equal(daily(build(rows)).acquisitionDaily!.total!.amount,5088); // 1488 + 2300 + 1300
  const dailyRows=[restage('one',date,1000,1,true,{shippingCost:300,dailyPurchaseTotal:1188,purchaseQuantity:1}),ledger('copy',date,1188,1)];
  assert.equal(daily(build(dailyRows)).acquisitionDaily!.total!.unknownAmount,1);
});

test('actual generation reader restores compressed daily audit; corrupt evidence fails closed',async()=>{
  const b=build([restage('one','2026-12-04',1000,1)]),{manifest,shards}=makeAnalysisManifest(b);
  let manifestJson=JSON.stringify(manifest);
  const db={send:async(command:unknown)=>{
    const c=command as {constructor:{name:string};input:{RequestItems?:Record<string,{Keys:{id:string}[]}>}};
    if(c.constructor.name==='GetCommand')return {Item:{generation:asOf,analysisManifestJson:manifestJson}};
    assert.equal(c.constructor.name,'BatchGetCommand');
    return {Responses:{table:c.input.RequestItems!.table.Keys.map(k=>({id:k.id,analysisShardJson:shards.find(s=>s.id===k.id)!.json}))}};
  }} as unknown as Parameters<typeof loadAnalysis>[0];
  const loaded=await loadAnalysis(db,'table',dailyPurchaseRequest('2026-12'),Date.parse(asOf));
  assert.equal(loaded.status,'ok');if(loaded.status==='ok')assert.deepEqual(daily(loaded.build).acquisitionDaily,daily(b).acquisitionDaily);
  manifest.header.purchaseAuditGzip='corrupt';manifestJson=JSON.stringify(manifest);
  assert.equal((await loadAnalysis(db,'table',dailyPurchaseRequest('2026-12'),Date.parse(asOf))).status,'error');
});

test('confirmed returns and cancellations subtract once; missing original cannot masquerade as zero',()=>{
  const rows=[restage('root','2026-12-04',1000,2,false)];
  const b=buildAnalysis(rows,workflows,[
    fixtureLot('return','2026-12-05',1,1188,{operation:'return',originalLotId:'RESTAGE:2026-12-04%23root'}),
    fixtureLot('cancel','2026-12-06',1,1188,{operation:'cancellation',originalLotId:'RESTAGE:2026-12-04%23root'}),
    fixtureLot('orphan','2026-12-07',1,999,{operation:'return',originalLotId:'missing-original'}),
  ],asOf,asOf);
  const r=daily(b).acquisitionDaily!;
  assert.equal(r.total!.amount,0);assert.equal(r.total!.quantity,0);
  assert.equal(r.total!.unknownAmount,1);assert.equal(r.points[2].returns,1188);
  assert.equal(r.audit!.find(e=>e.date==='2026-12-07')!.merchandiseAmount,null);
});

test('office-only original is excluded from merchandise amount, pieces and lot count',()=>{
  const r=daily(build([restage('office','2026-12-04',1000,1,true,{categoryId:'office'})])).acquisitionDaily!;
  assert.equal(r.total!.amount,0);assert.equal(r.total!.quantity,0);assert.equal(r.points[0].lots,0);
  assert.equal(r.audit![0].otherAmount,1188);assert.equal(r.audit![0].otherQuantity,1);
});

function trefacMemo(id:string,date:string,hammer:number,sets:number,pieces:number,total:number,unit:number,extra:Partial<AnalysisSource>={}) {
  return fixtureInventory('memo-'+id,0,unit,{sourceSystem:'ZAICO',sourceInventoryId:id,transactionDate:date,counterpartyName:'トレファク',
    adminMemo:`トレファク 商品ID:${id} 出品番号:116\n落札日時:${date}T01:06:17.648Z\n落札単価:${hammer}円／落札数量:${sets}組／1組:${pieces}点\n仕入れ合計:${total}円（落札額×1.21）\n購入単価:${unit}円（点数で割り、四捨五入）`,...extra});
}

test('Trefac dated original receipt and rounded three-piece copies reconcile once with a unique account',()=>{
  const date='2026-12-02';
  const original=fixtureInventory('original',0,26217,{transactionDate:date,counterpartyName:'トレファク',dailyPurchaseTotal:78650,purchaseQuantity:3,customFields:{__trefacImport:{account:'test',goodsId:'5815449',soldAt:date+'T01:06:17.648Z',quantity:3,purchaseTotal:78650}}});
  const memo=trefacMemo('5815449',date,65000,1,3,78650,26217,{dailyPurchaseTotal:78650,purchaseQuantity:3});
  const rows=[original,memo,{...memo,id:'second-copy',quantity:999}];
  const before=JSON.stringify(rows),b=build(rows),r=daily(b).acquisitionDaily!;
  assert.equal(r.total!.amount,78650);assert.equal(r.total!.quantity,3);assert.equal(r.points[0].lots,1);
  assert.equal(r.audit![0].inventoryIds.length,3);assert.equal(b.acquisitions.length,1);
  assert.equal(JSON.stringify(rows),before);assert.deepEqual(build(rows.toReversed()).purchaseAudit,b.purchaseAudit);
});

test('Trefac exact legacy receipts recover dated purchases with blank transaction type, never current stock',()=>{
  const rows=[trefacMemo('5821409','2026-12-16',11750,1,1,14218,14218),trefacMemo('5821387','2026-12-16',1250,1,1,1513,1513),trefacMemo('5821384','2026-12-16',10250,1,1,12403,12403),trefacMemo('5821244','2026-12-16',21750,1,1,26318,26318),trefacMemo('5824223','2026-12-23',64000,1,1,77440,77440)];
  const r=daily(build(rows)).acquisitionDaily!;
  assert.equal(r.points[0].amount,54452);assert.equal(r.points[0].quantity,4);
  assert.equal(r.points[1].amount,77440);assert.equal(r.points[1].quantity,1);
});

test('Trefac ambiguous accounts, receipt changes, wrong date and returns do not become manual purchases',()=>{
  const memo=trefacMemo('5815449','2026-12-02',65000,1,3,78650,26217,{transactionType:'買受'});
  for(const changed of [{...memo,purchasePrice:26218},{...memo,transactionDate:'2026-12-03'},{...memo,transactionType:'返品'},{...memo,adminMemo:memo.adminMemo!.replace('78650','78651')}]) {
    const r=daily(build([changed])).acquisitionDaily!;assert.equal(r.total!.amount,0);assert.equal(r.total!.unknownAmount,1);
  }
  const originals=['a','b'].map(account=>fixtureInventory(account,0,26217,{transactionDate:'2026-12-02',customFields:{__trefacImport:{account,goodsId:'5815449',soldAt:'2026-12-02T01:06:17.648Z',quantity:3,purchaseTotal:78650}}}));
  const r=daily(build([memo,...originals])).acquisitionDaily!;
  assert.equal(r.total!.amount,157300);assert.equal(r.total!.unknownAmount,1);
});

test('Yahoo independent structured originals with daily totals include shipping once and dedupe original IDs across supplier labels',()=>{
  const specs:[string,number,number][]=[['2026-12-01',10000,1440],['2026-12-02',1320,0],['2026-12-04',3905,970],['2026-12-14',92158,0]];
  const rows=specs.map(([date,itemTotal,shipping],i)=>fixtureInventory('yahoo-'+i,0,itemTotal+shipping,{transactionDate:date,shippingCost:shipping,dailyPurchaseTotal:itemTotal+shipping,purchaseQuantity:1,counterpartyName:'同一ショップ',customFields:{__yahooPurchaseImport:{auctionId:'a12345678'+i,date,quantity:1,itemTotal,shipping}}}));
  rows.push({...rows[0],id:'copy',counterpartyName:'別表記'});
  const b=build(rows),r=daily(b).acquisitionDaily!;
  assert.equal(r.total!.amount,109793);assert.equal(r.total!.quantity,4);assert.equal(r.total!.unknownAmount,0);
  assert.equal(b.acquisitions.length,4);
});

test('Yahoo exact legacy receipt corroborates ledger quantity and total; unrelated equal-price IDs remain distinct',()=>{
  const make=(id:string)=>fixtureInventory(id,999,14510,{sourceSystem:'ZAICO',sourceInventoryId:id,transactionDate:'2026-12-06',transactionType:'買受',purchaseQuantity:2,dailyPurchaseTotal:29020,shippingCost:9020,adminMemo:`ヤフオク仕入れ / オークションID：${id}\n商品合計（税込） 20000円 / 送料配分 9020円`});
  const rows=[make('g1247930480'),make('g1247930481')];
  const r=daily(build(rows)).acquisitionDaily!;
  assert.equal(r.total!.amount,58040);assert.equal(r.total!.quantity,4);
  for(const changed of [{...rows[0],purchaseQuantity:3},{...rows[0],shippingCost:0},{...rows[0],dailyPurchaseTotal:30000},{...rows[0],adminMemo:rows[0].adminMemo+'\n商品合計（税込） 20000円 / 送料配分 9020円'}]) {
    const d=daily(build([changed])).acquisitionDaily!;assert.equal(d.total!.amount,0);assert.equal(d.total!.unknownAmount,1);
  }
});

test('Mercari direct purchase receipt corroborates original ID, purchased date, net coupon amount and acquired quantity',()=>{
  // Contract fixture from the supplied evidence, not a copy of the unseen live memo.
  const row=fixtureInventory('cassina',0,19599,{sourceSystem:'ZAICO',sourceInventoryId:'cassina',transactionDate:'2026-12-25',transactionType:'買受',purchaseQuantity:1,shippingCost:0,adminMemo:'メルカリ 商品ID:m12345678901\n購入日時:2026/12/25 10:00\n19,999-400=19,599円\n送料込み・出品者負担'});
  const r=daily(build([row,{...row,id:'receipt-copy'}])).acquisitionDaily!;
  assert.equal(r.total!.amount,19599);assert.equal(r.total!.quantity,1);
  for(const changed of [{...row,transactionDate:'2026-12-24'},{...row,purchaseQuantity:2},{...row,purchasePrice:19999},{...row,shippingCost:400},{...row,adminMemo:row.adminMemo!.replace('購入日時','出品日時')},{...row,adminMemo:row.adminMemo!.replace('400=','500=')}]) {
    const d=daily(build([changed])).acquisitionDaily!;assert.equal(d.total!.amount,0);assert.equal(d.total!.unknownAmount,1);
  }
});

test('conflicting copies of a unique Trefac original stay unresolved and supplier-label changes remain order independent',()=>{
  const date='2026-12-02';
  const memo=trefacMemo('5815449',date,65000,1,3,78650,26217);
  const original=fixtureInventory('original',0,26217,{transactionDate:date,counterpartyName:'トレファク',customFields:{__trefacImport:{account:'test',goodsId:'5815449',soldAt:date+'T01:06:17.648Z',quantity:3,purchaseTotal:78651}}});
  const r=daily(build([memo,original])).acquisitionDaily!;
  assert.equal(r.total!.amount,0);assert.equal(r.total!.unknownAmount,1);
  assert.match(r.audit![0].issues.join(),/同じIDの金額または購入数量が不一致/);
  const yahoo=fixtureInventory('one',0,11440,{transactionDate:date,counterpartyName:'supplier A',customFields:{__yahooPurchaseImport:{auctionId:'a123456789',date,quantity:1,itemTotal:10000,shipping:1440}}});
  const rows=[yahoo,{...yahoo,id:'two',counterpartyName:'supplier B'}];
  assert.deepEqual(build(rows).purchaseAudit,build(rows.toReversed()).purchaseAudit);
});

test('actual-form Mercari labels verify net purchase amount and reject conflicting coupon math',()=>{
 const row=fixtureInventory('mercari-real-form',0,19599,{sourceSystem:'ZAICO',sourceInventoryId:'mercari-real-form',transactionDate:'2026-12-25',transactionType:'買受',purchaseQuantity:1,shippingCost:0,adminMemo:'【記入メモ】\nメルカリ購入。商品ID：m12345678901。\n購入日時：2026/12/25 15:57。商品代金19,999円－値引き400円＝仕入額19,599円。送料込み（出品者負担）。'});
 const r=daily(build([row])).acquisitionDaily!;assert.equal(r.total!.amount,19599);assert.equal(r.total!.quantity,1);
 const bad=daily(build([{...row,adminMemo:row.adminMemo!.replace('値引き400','値引き401')}])).acquisitionDaily!;assert.equal(bad.total!.unknownAmount,1);assert.equal(bad.total!.amount,0);
});
test('explicit copied Yahoo receipt with ledger declaration in memo verifies quantity, date and cost',()=>{
 const row=fixtureInventory('yahoo-legacy-note',0,42500,{sourceSystem:'ZAICO',sourceInventoryId:'yahoo-legacy-note',transactionDate:'2026-12-17',transactionType:null,purchaseQuantity:1,dailyPurchaseTotal:null,adminMemo:'ヤフオク仕入れ / オークションID：s1234567890\n商品合計（税込） 42500円 / 送料配分 0円',note:'取引区分：買受\nその日の仕入れ合計金額（他商品含む）：42,500円'});
 const r=daily(build([row])).acquisitionDaily!;assert.equal(r.total!.amount,42500);assert.equal(r.total!.quantity,1);
 assert.equal(daily(build([{...row,note:'取引区分：返品\nその日の仕入れ合計金額（他商品含む）：42,500円'}])).acquisitionDaily!.total!.unknownAmount,1);
});

test('exact order receipt counts purchased lot once across bundle and split copies',()=>{
 const note='注文番号：example123\n注文日：2026年12月4日\n購入元サイト：bic-reyouth.shop\n商品番号：EG20253\nホワイト3点、税込商品単価11,000円、商品代小計33,000円。\n送料欄1,375円はホワイト3点分の合計（注文送料を白黒に半分ずつ配分）。原価欄11,000円は送料別の商品単価。ホワイト3点の送料込合計34,375円。';
 const base=fixtureInventory('order-a',0,33000,{sourceSystem:'ZAICO',sourceInventoryId:'a',transactionDate:'2026-12-04',transactionType:null,purchaseQuantity:null,shippingCost:1375,note});
 const copy={...base,id:'order-b',sourceInventoryId:'b',purchasePrice:11000,shippingCost:458};
 const r=daily(build([base,copy])).acquisitionDaily!;assert.equal(r.total!.amount,34375);assert.equal(r.total!.quantity,3);
 const bad=daily(build([{...base,note:note.replace('34,375','34,376')}])).acquisitionDaily!;assert.equal(bad.total!.unknownAmount,1);
});
test('explicit dated single card receipt corroborates price and quantity',()=>{
 const row=fixtureInventory('receipt',0,5500,{sourceSystem:'ZAICO',sourceInventoryId:'receipt',counterpartyName:'テスト販売店 1号店',transactionDate:'2026-12-04',transactionType:'買受',purchaseQuantity:1,shippingCost:null,note:'2026/12/04 16:41購入。税込5,500円（内消費税500円）、クレジットカード決済。領収書番号 S338023-00172。仕入先商品番号5701000270305。'});
 const r=daily(build([row])).acquisitionDaily!;assert.equal(r.total!.amount,5500);assert.equal(r.total!.quantity,1);
 assert.equal(daily(build([{...row,purchaseQuantity:2}])).acquisitionDaily!.total!.unknownAmount,1);
});

test('store transcription without original receipt identity remains unresolved even with matching tax math',()=>{
 const row=fixtureInventory('store-receipt',0,25000,{sourceSystem:'ZAICO',sourceInventoryId:'store-receipt',transactionDate:'2026-12-14',transactionType:'買受',purchaseQuantity:1,shippingCost:null,note:'2026/12/14 Re roomにて1点仕入れ。税込25,000円（レシート税抜22,728円、消費税2,272円）。'});
 const r=daily(build([row,{...row,id:'copy',sourceInventoryId:'copy'}])).acquisitionDaily!;assert.equal(r.total!.unknownAmount,2);assert.equal(r.total!.amount,0);
});
test('RESTAGE original ID deduplicates globally across supplier labels and conflicts fail closed',()=>{
 const date='2026-12-18';
 const row=fixtureInventory('restage-original',0,1188,{transactionDate:date,transactionType:'買受',counterpartyName:'リステージオークション',customFields:{__restageImport:{date,goodsId:'1234567',hammerPrice:1000,quantity:1,isBundle:false}}});
 const rows=[row,{...row,id:'copy',counterpartyName:'別表記'}];
 const r=daily(build(rows)).acquisitionDaily!;assert.equal(r.total!.amount,1188);assert.equal(r.total!.quantity,1);
 assert.deepEqual(build(rows).purchaseAudit,build(rows.toReversed()).purchaseAudit);
 const conflicting={...rows[1],customFields:{__restageImport:{date,goodsId:'1234567',hammerPrice:2000,quantity:1,isBundle:false}}};
 assert.equal(daily(build([row,conflicting])).acquisitionDaily!.total!.unknownAmount,1);
 const dailyRows=rows.map(x=>({...x,dailyPurchaseTotal:1188,purchaseQuantity:1}));
 assert.equal(daily(build(dailyRows)).acquisitionDaily!.total!.unknownAmount,1);
});
test('original embedded in a mixed daily group cannot also confirm a cross-group copy',()=>{
 const date='2026-12-02';
 const a=fixtureInventory('original-a',0,1000,{transactionDate:date,transactionType:'買受',counterpartyName:'店A',dailyPurchaseTotal:5000,purchaseQuantity:2,customFields:{__yahooPurchaseImport:{auctionId:'a1234567890',date,itemTotal:1000,shipping:0,quantity:1}}});
 const unidentified=fixtureInventory('daily-copy',0,4000,{sourceSystem:'ZAICO',sourceInventoryId:'daily-copy',transactionDate:date,transactionType:'買受',counterpartyName:'店A',dailyPurchaseTotal:5000,purchaseQuantity:2});
 const identical={...a,id:'copy-identical',counterpartyName:'店B',dailyPurchaseTotal:null,purchaseQuantity:1};
 const different={...identical,id:'copy-different',customFields:{__yahooPurchaseImport:{auctionId:'a1234567890',date,itemTotal:2000,shipping:0,quantity:1}}};
 for(const copy of [identical,different]){
  const rows=[a,unidentified,copy],r=daily(build(rows)).acquisitionDaily!;
  assert.equal(r.total!.amount,0);assert.equal(r.total!.unknownAmount,1);
  assert.deepEqual(build(rows).purchaseAudit,build(rows.toReversed()).purchaseAudit);
 }
});
test('local card receipt numbers are namespaced by explicit issuing store, not globally unique',()=>{
 const row=fixtureInventory('card-local-a',0,5500,{sourceSystem:'ZAICO',sourceInventoryId:'card-a',counterpartyName:'テスト販売店 A店',transactionDate:'2026-12-04',transactionType:'買受',purchaseQuantity:1,note:'2026/12/04 16:41購入。税込5,500円（内消費税500円）、クレジットカード決済。領収書番号 S338023-00172。仕入先商品番号5701000270305。'});
 const other={...row,id:'card-local-b',sourceInventoryId:'card-b',counterpartyName:'テスト販売店 B店'};
 const copy={...row,id:'card-local-copy',sourceInventoryId:'card-copy'};
 const r=daily(build([row,other,copy])).acquisitionDaily!;assert.equal(r.total!.amount,11000);assert.equal(r.total!.quantity,2);
 const unknown=daily(build([{...row,counterpartyName:''}])).acquisitionDaily!;assert.equal(unknown.total!.unknownAmount,1);
});
test('rejected marketplace and card receipt formats cannot fall through to manual acquisition quantities',()=>{
 const base=fixtureInventory('card-rejected',0,5500,{counterpartyName:'',transactionDate:'2026-12-04',transactionType:'買受',purchaseQuantity:1,dailyPurchaseTotal:null,note:'2026/12/04 16:41購入。税込5,500円（内消費税500円）、クレジットカード決済。領収書番号 S338023-00172。仕入先商品番号5701000270305。'});
 for(const sourceSystem of [undefined,'OTHER_IMPORT']){
  const row={...base,sourceSystem,sourceInventoryId:'a'},copy={...row,id:'card-copy',sourceInventoryId:'b'};
  const rows=[row,copy],r=daily(build(rows)).acquisitionDaily!;
  assert.equal(r.total!.amount,0);assert.equal(r.total!.unknownAmount,2);assert.deepEqual(build(rows).purchaseAudit,build(rows.toReversed()).purchaseAudit);
 }
});
test('invalid explicit RESTAGE day totals or quantities must not be replaced with embedded ledger values',()=>{
 const date='2026-12-18',row=fixtureInventory('day-original',0,1188,{transactionDate:date,transactionType:'買受',counterpartyName:'リステージオークション',dailyPurchaseTotal:1188,purchaseQuantity:1,customFields:{__restageImport:{date,goodsId:'1234567',hammerPrice:1000,quantity:1,isBundle:false,ledger:{purchaseTotal:1188,quantity:1}}}});
 assert.equal(daily(build([row])).acquisitionDaily!.total!.amount,1188);
 for(const invalid of [{dailyPurchaseTotal:-1},{dailyPurchaseTotal:1188.5},{purchaseQuantity:-1},{purchaseQuantity:1.5}]){
  const rows=[row,{...row,id:'day-copy',...invalid}],r=daily(build(rows)).acquisitionDaily!;assert.equal(r.total!.amount,0);assert.equal(r.total!.unknownAmount,1);assert.deepEqual(build(rows).purchaseAudit,build(rows.toReversed()).purchaseAudit);
 }
});

test('Mercari no-colon identity with contradicted purchase date cannot bypass receipt validation',()=>{
 const base=fixtureInventory('mercari-rejected',0,19599,{transactionDate:'2026-12-25',transactionType:'買受',purchaseQuantity:1,dailyPurchaseTotal:null,shippingCost:0,counterpartyName:'メルカリ',adminMemo:'メルカリ 商品ID m12345678901\n購入日時:2026/12/24 10:00\n19,999-400=19,599円\n送料込み・出品者負担'});
 for(const sourceSystem of [undefined,'OTHER_IMPORT']){
  const row={...base,sourceSystem,sourceInventoryId:'a'},copy={...row,id:'mercari-copy',sourceInventoryId:'b'};
  const rows=[row,copy],r=daily(build(rows)).acquisitionDaily!;
  assert.equal(r.total!.amount,0);assert.equal(r.total!.unknownAmount,2);assert.deepEqual(build(rows).purchaseAudit,build(rows.toReversed()).purchaseAudit);
 }
});

import {applyPurchaseHistory,receiptDigest} from './purchaseHistory';
test('historical receipts count the hammer once, not one supplier day per split, detect scope changes',()=>{
 const date='2026-12-11';
 const entries=build([ledger('a',date,11880,10),ledger('b',date,11880,10)]).purchaseAudit!;
 const day={date,source:'RESTAGE',digest:receiptDigest(entries),lines:[['123',1000,10,10,2]],rate:1188};
 const result=applyPurchaseHistory(entries,[day]);
 assert.equal(result.length,1);assert.equal(result[0].merchandiseAmount,9504);assert.equal(result[0].merchandiseQuantity,8);
 assert.throws(()=>applyPurchaseHistory(entries,[day,day]));
 assert.throws(()=>applyPurchaseHistory(entries,[{...day,lines:[...day.lines,...day.lines]}]));
 assert.equal(applyPurchaseHistory(entries.map(e=>({...e,issues:['備品']})),[day])[0].merchandiseAmount,null);
});
test('shared Yahoo purchase never counts the full joint order',()=>{
 const r=fixtureInventory('shared',2,36117,{sourceSystem:'ZAICO',transactionDate:'2026-12-14',note:'6点216700円購入 山分け',customFields:{__yahooPurchaseImport:{auctionId:'v1234567890',date:'2026-12-14',quantity:1,itemTotal:216700,shipping:0}}});
 assert.equal(daily(build([r])).acquisitionDaily!.total!.unknownAmount,1);
});

test('a missing source tag cannot make an auction day quantity a manual line',()=>{
 const r=fixtureInventory('legacy',1,27027,{transactionType:'買受',transactionDate:'2026-12-09',counterpartyName:'リステージオークション',purchaseQuantity:17});
 assert.equal(daily(build([r])).acquisitionDaily!.total!.unknownAmount,1);
});

test('supplier settlement separates admission, prior date corrections and original freight',()=>{
 const date='2026-12-18';
 const entries=build([ledger('one',date,84645,10)]).purchaseAudit!;
 const day={date,source:'RESTAGE',digest:receiptDigest(entries),lines:[['123',71250,1,10,0]],rate:1188,
   settlement:{total:97878,admission:1650,freight:0,other:0,adjustments:[['456',9750,3]]}};
 const [result]=applyPurchaseHistory(entries,[day]);
 assert.equal(result.merchandiseAmount,96228);assert.equal(result.merchandiseQuantity,13);
 assert.throws(()=>applyPurchaseHistory(entries,[{...day,settlement:{...day.settlement,total:100000}}]));
 const [pending]=applyPurchaseHistory(entries,[{...day,settlement:{...day.settlement,other:null}}]);
 assert.equal(pending.merchandiseAmount,null);
 const [missing]=applyPurchaseHistory(entries,[{...day,unlinked:['123']}]);
 assert.equal(missing.merchandiseAmount,null);
});

test('conflicting payment cannot fall through to day quantity; equipment refunds require allocation',()=>{
 const date='2026-12-11';
 const r=fixtureInventory('receipt',1,1000,{transactionType:'買受',transactionDate:date,purchaseQuantity:17,customFields:{entryMemo:'ヤフオク仕入れ オークションID a1234567890 かんたん決済 1000円'}});
 assert.equal(daily(build([r])).acquisitionDaily!.total!.unknownAmount,1);
 const entries=build([ledger('one',date,1188,1)]).purchaseAudit!;
 const day={date,source:'RESTAGE',digest:receiptDigest(entries),lines:[['123',1000,1,1,1]],rate:1188,
   settlement:{total:0,admission:0,freight:0,other:0,adjustments:[['123',-1000,-1]]}};
 assert.equal(applyPurchaseHistory(entries,[day])[0].merchandiseQuantity,null);
});

test('provisional purchase costs do not change verified totals or multiply by stock or a ledger quantity',()=>{
  const base={sourceSystem:'ZAICO',transactionDate:'2026-12-02',transactionType:'買受'};
  const rows=[
    fixtureInventory('manual-est',54,50000,{...base,purchaseQuantity:6,note:'レシート'}),
    fixtureInventory('joint-est',999,36117,{...base,purchaseQuantity:2,note:'6点216700円購入 山分け'}),
    fixtureInventory('bundle-est',0,2000,{...base,purchaseQuantity:1,note:'まとめて取引、2点各2,000円',shippingCost:4510}),
    fixtureInventory('gear-est',5,5000,{...base,categoryId:'office'}),
    fixtureInventory('cancel-est',8,100000,{...base,note:'キャンセル'}),
  ];
  const group=daily(build(rows)).acquisitionDaily!;
  assert.equal(group.total!.amount,0);
  assert.equal(group.total!.provisionalCount,3);
  assert.equal(group.total!.combinedAmount,126234);
  assert.equal(group.points[0].provisionalAmount,126234);
  assert.deepEqual(daily(build(rows.toReversed())).acquisitionDaily,group);
});
test('provisional unit estimates protect against duplicated IDs, unknown shared costs and daily totals',()=>{
  const base={sourceSystem:'ZAICO',transactionDate:'2026-12-02',transactionType:'買受'};
  const rows=[
    fixtureInventory('x',1,36000,{...base,adminMemo:'ヤフオク商品ID：a1234567890'}),
    fixtureInventory('y',1,36000,{...base,note:'ヤフオク仕入れ：1234567890'}),
    fixtureInventory('z',6,216700,{...base,note:'共同購入',purchaseQuantity:6}),
    fixtureInventory('ledger',12,3000,{...base,dailyPurchaseTotal:50000,purchaseQuantity:10})
  ];
  assert.equal(daily(build(rows)).acquisitionDaily!.total!.provisionalAmount,0);
});
