import test from 'node:test';
import assert from 'node:assert/strict';
import {ecListingIneligibleReason,isEcListingEligible} from './ecEligibility';

test('explicit wholesale allocation blocks normal publication even if selling category remains',()=>{
  const item={customFields:{__belloWholesaleOnly:true}};
  for(const category of ['販売中','出品待ち','業者間',null])assert.equal(isEcListingEligible(category,item),false);
});
test('persisted AWSJSON and legacy encoded fields retain the wholesale publication block',()=>{
  const fields={__belloWholesaleOnly:true,other:'preserved'};
  for(const customFields of [JSON.stringify(fields),JSON.stringify(JSON.stringify(fields))])assert.equal(isEcListingEligible('販売中',{customFields}),false);
});
test('pre-existing unselected industry products remain eligible under their original rules',()=>{
  assert.equal(isEcListingEligible('業者間',{customFields:{}}),true);
  assert.equal(isEcListingEligible('販売中'),true);
  assert.equal(isEcListingEligible('販売中',{customFields:{__belloWholesaleOnly:false}}),true);
  assert.equal(isEcListingEligible('販売中',{customFields:{__belloWholesaleOnly:'true'}}),true);
});
test('existing forbidden categories remain forbidden without an allocation flag',()=>{
  for(const category of ['発送完了','事務所備品','コーディネート用','リース/コーディネート','　リース／コーディネート　','無償提供','破棄'])assert.equal(isEcListingEligible(category,{customFields:{}}),false);
});
test('publication refusal explains the selected allocation rather than mislabeling selling category',()=>{
  assert.match(ecListingIneligibleReason('販売中',{customFields:{__belloWholesaleOnly:true}}),/業者間用/);
  assert.match(ecListingIneligibleReason('破棄'),/破棄/);
});
