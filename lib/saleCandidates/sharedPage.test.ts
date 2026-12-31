import test from 'node:test';
import assert from 'node:assert/strict';
import {allocatePage,physicalMatch} from './sharedPage';
import {aggregateSaleStock} from './saleStock';
const cats=[{id:'open',name:'販売中'},{id:'closed',name:'発送完了'}];
const current={id:'B004943',name:'Anonymous Coffee Table （関連:別）',width:'90.5',depth:'90.5',height:'40.5',quantity:1,categoryId:'open',updatedAt:'2026-10-20'};
const prior={...current,id:'B005237',saleEndDate:'2026-12-05',categoryId:'closed',externalProductId:'prior',updatedAt:'2026-12-06'};
const choose=(rows:Record<string,unknown>[])=>allocatePage(rows,cats,'now',1,'2026-12-31');
test('reused page never reuses a sold record or guesses unknown chronology',()=>{
 assert.equal(choose([prior,current])?.id,current.id);
 assert.equal(choose([prior]),undefined);
 assert.equal(choose([{...prior,externalProductId:'now'},current]),undefined);
 assert.equal(choose([{...prior,updatedAt:'2027-01-01'},current]),undefined);
 assert.equal(choose([{...prior,saleEndDate:null},current]),undefined);
});
test('two interchangeable rows give one remaining, mixed condition needs review',()=>{
 const peer={...current,id:'other'};
 assert.equal(choose([peer,current])?.id,choose([current,peer])?.id);
 assert.equal(choose([current,{...peer,damageNotes:'chip'}]),undefined);
 assert.equal(choose([current,{...peer,quantity:null}]),undefined);
 const page=['CHANNEL:BASE:123'];
 assert.equal(aggregateSaleStock(current,0,[current,peer,prior],cats,{B004943:page,other:page,B005237:page}).quantity,1);
 assert.throws(()=>aggregateSaleStock(current,0,[current,peer],cats,{B004943:[...page,'PRODUCT:1'],other:[...page,'PRODUCT:2']}));
});
test('unlinked stock needs dimensions and documented condition even with a matching title',()=>{
 const condition='天板表面やフレーム部分に、使用に伴うスレや小傷が一部ございます。\n天板の縁に小さな欠けがあります。';
 const detail='幅:90.5cm 奥行:90.5cm 高さ:40.5cm '+condition;
 const match=(d:string)=>physicalMatch(current,'Anonymous Coffee Table （関連:他）',d,'◎コンディション文\n'+condition);
 assert.ok(match(detail));assert.ok(!match(detail.replace('90.5','90')));assert.ok(!match(detail.replace('欠け','傷')));
});
