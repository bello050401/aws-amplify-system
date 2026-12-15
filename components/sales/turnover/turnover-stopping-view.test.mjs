import test from 'node:test';
import assert from 'node:assert/strict';
import {renderStoppingOverview,renderStoppingRows} from './turnover-stopping-view.js';
import {evaluateStoppingDecision} from './turnover-stopping.js';
import {calculateTurnover} from './turnover-calculation.js';
const group={key:'照明',category:'照明',recordCount:100,monthlyStorage:100,
  months:Array.from({length:12},()=>({atRiskRecords:50,atRisk:100,retailProbability:.2,wholesaleProbability:.1,
    disposalProbability:0,giveawayProbability:0,unknownProbability:0,conditionalRetention:.7}))};
test('product cards escape source and expose missing-cost budget separately from profit with reconciled recovery path',()=>{
  const r=evaluateStoppingDecision({id:'<id>',name:'<照明>',category:'照明',currentPrice:20000,purchaseCost:5000,
    saleAgeMonths:0,ageMonths:3,quantity:5},group,{}, {wholesaleNet:5000,retailFee:0,monthlyMaintenance:0});
  const html=renderStoppingRows([r]);
  for(const s of ['&lt;照明&gt;','&lt;id&gt;','未確認費用に使える1か月の期待額','利益ではありません','今業販','累計自然業販回収','期末未売却回収','生涯利益：未算出','確定見積りではありません','今後の追加整備費'])assert.ok(html.includes(s),s);
  assert.ok(!html.includes('<照明>'));assert.ok(!html.includes('NaN'));assert.ok(html.includes('5点'));
});
test('shared scenario retains entered fee/shipping/maintenance assumptions without a production save action',()=>{
  const html=renderStoppingOverview({categories:[]},{monthlyMaintenance:0,retailShipping:1000,retailFeeRate:.1});
  assert.ok(html.includes('data-decision-id="*"'));assert.ok(html.includes('value="10"'));
  assert.ok(html.includes('value="1000"'));assert.ok(html.includes('value="0"'));
  assert.ok(!html.includes('保存して'));assert.ok(html.includes('画面内の試算だけ'));
});
test('web actuals path includes independent stopping output without invoking old global optimization',()=>{
  const r=calculateTurnover({records:[{id:'x',name:'照明',category:'照明',status:'stock',quantity:1,purchaseCost:1000,
    purchaseDate:'2026-01-01',saleStartDate:'2026-02-01'}],settings:{},asOf:'2026-12-15'}, {actualsOnly:true});
  assert.equal(r.stopping.products.length,1);assert.equal(r.stopping.products[0].id,'x');
  assert.equal(r.simulation.optimized,undefined);assert.equal(r.simulation.actualsOnly,true);
  assert.equal(r.history.currentStock.length,1);
});
