import assert from 'node:assert/strict';
import {test} from 'node:test';
import {unpaidSaleMatch} from './unpaidSaleMatch';
const row={id:'sold-child',quantity:1,categoryIds:['sold','unpaid'],market:'ヤフオク',externalProductId:'g1247424811',salePrice:5000,customFields:JSON.stringify({__belloSale:{sourceInventoryId:'parent'},__belloYahooPayment:{state:'WAITING',candidateId:'candidate',auctionId:'g1247424811'}})};
const fields={quantity:1,categoryIds:['unpaid','sold'],market:'ヤフオク',externalProductId:'g1247424811',salePrice:5000,saleEndDate:null};
test('exact auction/quantity/unpaid state reuses child regardless of title or barcode',()=>{assert.equal(unpaidSaleMatch([row],fields,'76233642')?.id,row.id);});
test('same auction with changed quantity/date/categories, duplicate child or another source holds',()=>{for(const change of [{quantity:2},{saleEndDate:'2026-12-06'},{categoryIds:['unpaid']},{salePrice:6000}])assert.throws(()=>unpaidSaleMatch([row],{...fields,...change},'76233642'),/対応を確認/);assert.throws(()=>unpaidSaleMatch([row,{...row,id:'duplicate'}],fields,'76233642'));assert.throws(()=>unpaidSaleMatch([{...row,sourceInventoryId:'different'}],fields,'76233642'));});
test('barcode, title or another auction never claims a source',()=>{assert.equal(unpaidSaleMatch([row],{...fields,externalProductId:'g9999999999'},'76233642'),undefined);assert.equal(unpaidSaleMatch([{...row,customFields:'{}'}],fields,'76233642'),undefined);});
test('same barcode without auction evidence holds instead of creating a duplicate or guessing',()=>{assert.throws(()=>unpaidSaleMatch([{...row,barcode:'shared'}],{...fields,market:null,externalProductId:null,barcode:'shared'},'76233642'),/出品IDを照合/);});

test('payment before first remote pull still holds a barcode-only duplicate',()=>{const paid={...row,barcode:'shared',saleEndDate:'2026-12-06',customFields:JSON.stringify({__belloSale:{sourceInventoryId:'parent'},__belloYahooPayment:{state:'APPLIED',auctionId:'g1247424811'}})};assert.throws(()=>unpaidSaleMatch([paid],{...fields,market:null,externalProductId:null,barcode:'shared'},'76233642'),/出品IDを照合/);});
test('numeric-only auction candidates hold for review and never strip a prefix to claim a sale',()=>{
 for(const market of ['ヤフオク',null])assert.throws(()=>unpaidSaleMatch([row],{...fields,market,externalProductId:'1247424811'},'new'),/完全な出品IDと取引記録/);
 assert.equal(unpaidSaleMatch([{...row,customFields:'{}'}],{...fields,externalProductId:'1247424811'},'new'),undefined);
 assert.equal(unpaidSaleMatch([{...row,externalProductId:'g9999999999'}],{...fields,externalProductId:'1247424811'},'new'),undefined);
 assert.equal(unpaidSaleMatch([row],{...fields,externalProductId:'9999999999'},'new'),undefined);
});
