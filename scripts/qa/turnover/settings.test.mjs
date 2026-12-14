import test from 'node:test';
import assert from 'node:assert/strict';
import {validTurnoverOverrides} from '../../../lib/inventory/turnover/settings.ts';
import {DEFAULT_SETTINGS,CATEGORY_SPECS} from '../../../components/sales/turnover/turnover-stats.js';
import {SIMULATION_DEFAULTS} from '../../../components/sales/turnover/turnover-engine.js';
import {readSettings} from '../../../components/sales/turnover/turnover-settings.js';

test('all calculation defaults and optional unknown costs can be persisted',()=>{
  assert.ok(validTurnoverOverrides({...DEFAULT_SETTINGS,...SIMULATION_DEFAULTS}));
  assert.ok(validTurnoverOverrides({retailShipping:null,monthlyPurchaseLimit:0,wholesaleCostRatio:1.2,storageMode:'fixed'}));
  assert.ok(validTurnoverOverrides({categories:{'小物':{space:null,monthlyOverride:0}}}));
});
test('duration, denominator, unrecognized category and nonfinite numbers are rejected',()=>{
  for (const value of [{months:37},{months:1.5},{minBandSamples:0},{wholesaleCostRatio:0},{targetTurnMonths:null},
    {retailFeeRate:1.1},{wholesaleFeeRate:null},{warehouseSpaces:-1},{targetInventory:Infinity},
    {categories:{unexpected:{space:1,monthlyOverride:null}}},{categories:{'ソファ':{space:null,monthlyOverride:200}}},
    {categories:{'小物':{space:null,monthlyOverride:null}}},{status:'sold'},JSON.parse('{"__proto__":{}}')])
    assert.equal(validTurnoverOverrides(value),false);
});
test('timing inputs preserve unknown, measured zero and bounded day counts',()=>{
  assert.ok(validTurnoverOverrides({procurementDays:null,preparationDays:5,retailSettlementDays:0,wholesaleSettlementDays:30,monthlyLossRate:0.03}));
  for(const value of [{retailSettlementDays:-1},{wholesaleSettlementDays:3651},{preparationDays:1.5},{monthlyLossRate:1.01}])
    assert.equal(validTurnoverOverrides(value),false);
});
test('saving unchanged percentage and cost evidence preserves full source precision',()=>{
  const defaults={...DEFAULT_SETTINGS,...SIMULATION_DEFAULTS,retailShipping:101.123456789,retailFeeRate:0.08333333333333};
  const values={};
  for(const [k,v] of Object.entries(defaults)) {
    const scale=['wholesaleCostRatio','normalCostRatio','wholesaleFeeRate','retailFeeRate'].includes(k)?100:1;
    values[k]={value:typeof v==='number'?String(+(v*scale).toFixed(6)):typeof v==='string'?v:'',dataset:{scale}};
  }
  CATEGORY_SPECS.forEach(({space,monthlyOverride},i)=>{
    values['s'+i]={value:String(space??''),dataset:{}};
    values['p'+i]={value:String(monthlyOverride??''),dataset:{}};
  });
  const form={elements:{namedItem:key=>values[key]}};
  assert.deepEqual(readSettings(form,defaults,CATEGORY_SPECS),{});
  values.retailShipping.value='';
  values.targetInventory.value='11000000';
  assert.deepEqual(readSettings(form,defaults,CATEGORY_SPECS),{retailShipping:null,targetInventory:11000000});
});
