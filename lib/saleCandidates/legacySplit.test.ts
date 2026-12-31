import {test} from 'node:test';
import assert from 'node:assert/strict';
import {provenSplit} from './legacySplit';
const name='Example oak chair by sample manufacturer';
const p={id:'x',sourceInventoryId:'1',locationId:'new',transactionDate:'2026-09-14',saleStartDate:'2026-09-30',width:54,depth:45,height:76,listingNotes:'same',damageNotes:'scratches',name:'【在庫3】'+name};
const r={...p,id:'y',sourceInventoryId:'2',sku:'sku',name:'【在庫1】'+name,locationId:'old',barcode:'tw2026093015082712',createdAt:'2026-09-30T06:08:28.000Z',quantity:1};
const events=[['数量','6','5'],['locationId','old','new'],['商品名','【在庫6】'+name,'【在庫5】'+name]].map(([fieldName,oldValue,newValue])=>({inventoryId:'x',fieldName,oldValue,newValue,changedAt:'2026-09-30T12:05:28Z'}));
const child={inventoryId:'y',fieldName:'ZAICO同期',newValue:'ZAICO ID 2 から新規作成 (SKU sku)',changedAt:'2026-09-30T12:05:27Z'};
test('historical split requires both stock and location history, current identity and unique import',()=>{
 assert.ok(provenSplit(p,r,events,[child]));
 for(const change of [{quantity:2},{locationId:'other'},{damageNotes:'different'},{sku:'other'},{saleEndDate:'2026-12-30'}])assert.ok(!provenSplit(p,{...r,...change},events,[child]));
 assert.ok(!provenSplit(p,r,events.slice(1),[child]));
 assert.ok(!provenSplit(p,r,events,[child,child]));
 assert.ok(!provenSplit(p,r,events,[{...child,changedAt:'2026-09-30T12:00:00Z'}]));
});