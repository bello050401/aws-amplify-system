import test from 'node:test';
import assert from 'node:assert/strict';
import {renderStockRows} from './turnover-stock.js';
import {chart} from './turnover-charts.js';

test('stock uses registered inventory values and omits hypothetical decisions',()=>{
  const html=renderStockRows([{name:'<椅子>',brand:'<brand>',category:'椅子',quantity:3,purchaseCost:1000,currentPrice:2500,
    purchaseDate:'2026-01-02',saleStartDate:'2026-02-01',ageMonths:5,saleAgeMonths:4,cumulativeStorage:100,
    candidate:true,delta:-100,probability:.4,recommendedMonths:2,comparisons:[{months:1,delta:-100}]}]);
  for (const text of ['&lt;椅子&gt;','&lt;brand&gt;','3点','1,000円','2,500円','2026-01-02','2026-02-01','5か月','4か月','累積配賦保管費']) assert.ok(html.includes(text),text);
  for (const text of ['<椅子>','B−A','A/B','候補','比較案','期待収益','通常販売確率','NaN']) assert.ok(!html.includes(text),text);
});

test('unknown stock values remain unknown and empty stock has a clear message',()=>{
  const html=renderStockRows([{name:'日付なし',quantity:null,purchaseCost:null,currentPrice:null}]);
  assert.ok(html.includes('未算出'));assert.ok(html.includes('未分類'));assert.ok(html.includes('未記録'));
  assert.ok(!html.includes('0円'));assert.ok(renderStockRows([]).includes('一致する現在庫はありません'));
});

test('scatter plots require paired values and disclose both coordinates in their data table',()=>{
  assert.ok(!chart('原価率と営業利益',['1か月'],[{name:'利益',values:[100]}],{xvalues:[null]}).includes('<svg'));
  const html=chart('原価率と営業利益',['1か月'],[{name:'利益',values:[100]}],{xvalues:[40],xlabel:'原価率',xunit:'%',unit:'万円'});
  assert.ok(html.includes('<th scope="col">原価率</th>'));assert.ok(html.includes('40%</td><td>100万円'));
  assert.ok(!html.includes('NaN'));
});
