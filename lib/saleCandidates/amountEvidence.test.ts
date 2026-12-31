import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifySaleOffice} from './officeWorkflow';
import type {SaleCandidate} from './model';
const c={id:'sale',orderId:'order',state:'DONE',channel:'BASE',confirmedLineFee:2812,result:{sourceId:'i',soldId:'i',remainingQuantity:0,soldQuantity:1}} as SaleCandidate;
const row={id:'i',quantity:1,saleEndDate:'2026-12-31',market:'ベイス',externalProductId:'order',salePrice:42000,saleCommission:2812,customFields:{__belloSale:{total:42000,physicalQuantity:1,sourceInventoryId:'i',commissionTotal:2812}}};
test('BASE fee evidence compares order, saved sale and inventory without guessing',()=>{
 const ok=verifySaleOffice(c,undefined,row,row,undefined);
 assert.equal(ok.amountEvidence?.matches,true);
 assert.equal(ok.amountEvidence?.recordCommission,2812);
 assert.equal(ok.amountEvidence?.orderCommission,2812);
 const bad=verifySaleOffice({...c,confirmedLineFee:2800},undefined,row,row,undefined);
 assert.equal(bad.amountEvidence?.matches,false);
 assert.ok(bad.issues.includes('SALE_AMOUNTS_MISMATCH'));
 assert.equal(verifySaleOffice(c,undefined,row,{...row,customFields:{}},undefined).amountEvidence,undefined);
});