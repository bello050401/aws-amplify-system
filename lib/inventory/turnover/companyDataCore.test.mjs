import test from 'node:test';
import assert from 'node:assert/strict';
import {normalize,financialEvidence,compileBrands,chairPack} from './companyDataCore.mjs';

const Category=[{id:'s',name:'発送完了'},{id:'w',name:'販売中'},{id:'p',name:'入金待ち'}];
const sale={id:'A',name:'オーク ダイニングチェア',categoryId:'s',saleEndDate:'2026-10-12',transactionDate:'2026-05-01',
  market:'ヤフオク',purchasePrice:12000,salePrice:24000,saleCommission:1200};
const stock={id:'B',name:'ソファ',categoryId:'w',quantity:2,plannedSalePrice:35000,purchasePrice:10000,transactionDate:'2026-08-02'};
const source=(Inventory,Metadata=[])=>({Inventory,Category,Metadata,extractedAt:'2026-12-13T15:10:00.000Z'});

test('pagination concatenation can be reconciled against source counts; unknown and pending do not become sales',()=>{
  const result=normalize(source([sale,stock,{...sale,id:'C',saleEndDate:null},{...sale,id:'D',categoryId:'p'},
    {...stock,id:'E',name:'ラグ カーペット'},{...stock,id:'F',deletedAt:'2026-11-01'}]));
  assert.equal(result.asOf,'2026-12-14');
  assert.deepEqual(result.coverage.status,{sold:1,stock:1,unknown:1});
  assert.equal(result.coverage.retainedRows+Object.values(result.coverage.excluded).reduce((a,b)=>a+b,0),6);
  assert.equal(result.records[1].quantity,2);
  assert.equal(result.records[1].salePrice,null);
  assert.equal(result.records[1].initialPrice,null);
  assert.equal(result.records[1].currentPrice,35000);
  assert.throws(()=>normalize(source([sale,sale])),/重複/);
});

test('old chair lot totals, native sale unit costs, explicit per-field wholesale bases, and commission totals reconcile',()=>{
  const records=normalize(source([
    {...sale,id:'legacy',name:'【4脚セット】 ダイニングチェア'},
    {...sale,id:'native',customFields:JSON.stringify({__belloSale:{physicalQuantity:4}})},
    {...sale,id:'trade',market:'リステージ',customFields:{__belloWholesaleAmounts:{saleBasis:'unit',costBasis:'total',soldQuantity:4}}},
    {...sale,id:'unverified',market:'トレファク業者間',customFields:{__belloWholesaleAmounts:{saleBasis:'unit',costBasis:'total'}}},
  ])).records;
  const values=id=>{const row=records.find(r=>r.id===id);return [row.quantity,row.purchaseCost,row.salePrice,row.fee];};
  assert.deepEqual(values('legacy'),[4,3000,6000,300]);
  assert.deepEqual(values('native'),[4,12000,6000,300]);
  assert.deepEqual(values('trade'),[4,3000,24000,300]);
  assert.equal(values('unverified')[2],null);
  assert.equal(records.find(r=>r.id==='trade').channel,'wholesale');
  for (const name of ['【在庫4脚】チェア','在庫4脚セット チェア','2人掛け ソファ','チェア 検索:4脚セット','【2脚セット】チェア4脚セット']) assert.equal(chairPack(name),1);
});

test('sensitive notes and workflow labels are not included; a search suffix cannot create a brand',()=>{
  const rules=compileBrands([['Cassina','カッシーナ'],['HAY','ヘイ']]);
  const result=normalize(source([{...sale,name:'【テスト様の注文】 Cassina チェア 検索:テスト工房',note:'個人住所'},
    {...stock,name:'チェア テスト様用',sellerShippingCost:null,customFields:{saleShippingCost:3000,customerName:'個人住所'}},
    {...sale,id:'C',name:'チェア 検索:Cassina',market:'直接取引',transactionDate:'2026-10-20'},
  ]),rules);
  assert.equal(result.records[0].brand,'Cassina');assert.equal(result.records[1].name,'商品名非表示');
  assert.equal(result.records[1].shipping,null);assert.equal(result.records[2].brand,null);
  assert.equal(result.records[2].channel,'unknown');assert.equal(result.records[2].purchaseDate,null);
  assert.doesNotMatch(JSON.stringify(result),/テスト様|個人住所|テスト工房/);
});

test('explicit zero is distinct from missing and invalid inputs; missing retail prices can still be completed transactions',()=>{
  const [left,right]=normalize(source([{...sale,saleCommission:0,purchasePrice:0},{...sale,id:'B',saleCommission:null,purchasePrice:-5,salePrice:null}])).records;
  assert.equal(left.fee,0);assert.equal(left.purchaseCost,0);assert.equal(right.fee,null);assert.equal(right.purchaseCost,null);
  assert.equal(right.status,'sold');assert.equal(right.salePrice,null);
});

test('confirmed item metadata wins; category master workflow is not a product category',()=>{
  const [row]=normalize(source([sale],[{type:'taxonomy',categories:[{id:'cab',label:'収納家具'}]},
    {type:'kind',state:'confirmed',id:'kind',specification:{brand:'登録ブランド'}},
    {type:'inventory',inventoryId:'A',categoryState:'confirmed',categoryId:'cab',kindState:'confirmed',kindId:'kind',salesQuantity:2,saleCostTotal:1515}
  ])).records;
  assert.equal(row.category,'収納家具');assert.equal(row.quantity,2);assert.equal(row.purchaseCost,757.5);
  assert.equal(row.brand,'登録ブランド');
});

test('validated accounting categories are mutually exclusive and apply a per-item allocation without converting missing fields to zero',()=>{
  const rows=normalize(source([{...sale,name:'【2脚セット】チェア'},stock])).records;
  const ledger={period:'2026-10',observedOn:'2026-12-01',expenses:1000,rent:300,fees:100,shipping:40};
  const {values}=financialEvidence(rows,ledger);
  assert.deepEqual(values,{monthlyFixedRent:300,monthlyOtherSga:560,maintenancePerUnit:0,retailFeeRate:.05,retailShipping:20});
  assert.equal(rows[0].shipping,null);assert.equal(rows[0].maintenance,null);
  assert.deepEqual(financialEvidence(rows,null).values,{});
  assert.throws(()=>financialEvidence(rows,{...ledger,rent:999}),/費用内訳/);
  assert.throws(()=>financialEvidence(rows,{...ledger,shipping:null}),/科目金額/);
});

test('registered sale start/end are distinct from acquisition and missing start is never replaced',()=>{
 const records=normalize(source([{...sale,saleStartDate:'2026-09-20'}, {...sale,id:'B',saleStartDate:null},
   {...sale,id:'C',saleStartDate:'2026-02-31'}, {...sale,id:'D',salePrice:0}])).records;
 assert.equal(records[0].saleStartDate,'2026-09-20');assert.equal(records[0].purchaseDate,'2026-05-01');
 assert.equal(records[0].saleEndDate,'2026-10-12');assert.equal(records[1].saleStartDate,null);assert.equal(records[2].saleStartDate,null);
 assert.equal(records[3].status,'sold');assert.equal(records[3].salePrice,0);
});

test('only explicit dated dispositions are separate zero-proceeds competing exits; free text condition is withheld',()=>{
 const Category=[{id:'d',name:'廃棄'},{id:'g',name:'無償提供'},{id:'p',name:'入金待ち'}];
 const out=normalize({...source([{...sale,categoryId:'d',saleStartDate:'2026-06-01',salePrice:0,conditionRating:'B'},
   {...sale,id:'B',categoryId:'g',salePrice:0}, {...sale,id:'C',categoryId:'d',saleEndDate:null},
   {...sale,id:'D',categoryIds:['d','p'],categoryId:'d'}, {...sale,id:'E',categoryId:'g',salePrice:null,conditionRating:'テスト様住所'}]),Category});
 assert.equal(out.records.length,3);assert.equal(out.records[0].status,'closed');assert.equal(out.records[0].exitType,'disposal');
 assert.equal(out.records[0].salePrice,0);assert.equal(out.records[0].conditionRating,'B');assert.equal(out.records[1].exitType,'giveaway');
 assert.equal(out.records[2].conditionRating,null);assert.equal(out.coverage.excluded['終了日未確認の廃棄・無償提供'],2);
 assert.doesNotMatch(JSON.stringify(out),/テスト様住所/);
});

test('disposition proceeds conflicts remain excluded and explicit remaining quantities are retained',()=>{
 const out=normalize({...source([{...sale,categoryId:'d',salePrice:1000},{...sale,id:'B',categoryId:'d',salePrice:0,quantity:3}]),Category:[{id:'d',name:'廃棄'}]});
 assert.equal(out.records.length,1);assert.equal(out.records[0].quantity,3);assert.equal(out.coverage.excluded['処分区分と正の売価が矛盾'],1);
});
