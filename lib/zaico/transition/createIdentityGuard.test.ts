import assert from 'node:assert/strict';
import {test} from 'node:test';
import {findCreateIdentityCollision as collision} from './createIdentityGuard';
const source={inventoryId:'linked',sourceId:'1',fields:{name:'SANCAL 椅子',market:null,externalProductId:'1249190539',barcode:'source-code'}};
const local={name:'【ヤフオク】SANCAL 椅子',market:'ヤフオク',externalProductId:'f1249190539',barcode:'local-code'};
test('numeric-only source auction plus exact title blocks create without claiming a link',()=>assert.equal(collision('new',local,[source]),source));
test('numeric-only source auction plus barcode also holds',()=>assert.equal(collision('new',{...local,name:'異なる表記',barcode:'source-code'},[source]),source));
test('numeric coincidence alone never establishes a collision',()=>assert.equal(collision('new',{...local,name:'別の商品'},[source]),undefined));
test('human notes and other marketplace IDs are not stripped to guess identity',()=>{
 assert.equal(collision('new',{...local,name:'【社内メモ】SANCAL 椅子'},[source]),undefined);
 assert.equal(collision('new',{...local,market:'BASE'},[source]),undefined);
});
test('exact marketplace ID protects against a second page even if its title changed',()=>assert.ok(collision('new',{...local,externalProductId:'1249190539',name:'変更後'},[source])));
test('the linked page itself, unique IDs and missing IDs do not block creates',()=>{
 assert.equal(collision('linked',local,[source]),undefined);
 assert.equal(collision('new',{...local,externalProductId:'f9999999999'},[source]),undefined);
 assert.equal(collision('new',{...local,externalProductId:null},[source]),undefined);
});
