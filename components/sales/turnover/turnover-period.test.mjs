import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderSalesPeriod} from './turnover-period.js';
import {analyzeHistory,DEFAULT_SETTINGS} from './turnover-stats.js';
import {renderHistory,renderValidation} from './turnover-evidence.js';

test('period combines sales and procurement months without assigning sold cost to the sale month',()=>{
  const history=analyzeHistory([
    {id:'sold',name:'椅子',category:'椅子',quantity:2,status:'sold',purchaseDate:'2026-01-01',purchaseCost:1000,saleStartDate:'2026-02-01',saleEndDate:'2026-02-11',salePrice:3000,channel:'retail'},
    {id:'stock',name:'椅子',category:'椅子',quantity:1,status:'stock',purchaseDate:'2026-03-01',purchaseCost:5000,saleStartDate:'2026-03-02'},
  ],DEFAULT_SETTINGS,{asOf:'2026-04-01'});
  const html=renderSalesPeriod(history);
  for(const text of ['2026-01','2026-02','2026-03','10日','2,000円','5,000円','仕入れなし','成約なし','数量で加重']) assert.ok(html.includes(text),text);
  const rows=html.match(/<tr>.*?<\/tr>/g)||[];
  assert.ok(html.indexOf('<td>2026-03</td>')<html.indexOf('<td>2026-02</td>'));
  assert.ok(html.includes('集計基準日：2026-04-01'));
  assert.ok(rows.some(row=>row.includes('2026-01')&&row.includes('2,000円')&&row.includes('成約なし')));
  assert.ok(rows.some(row=>row.includes('2026-02')&&row.includes('10日')&&row.includes('仕入れなし')&&!row.includes('2,000円')));
});

test('period category filtering preserves missing costs and escapes registered categories',()=>{
  const purchase={recordCount:2,units:3,totalCost:null,knownCost:500,costKnownUnits:1,missingCostUnits:2,missingQuantityRecords:0};
  const sale={units:1,datedUnits:1,meanDays:12,medianDays:8,channels:{}};
  const history={monthlyPurchases:[{month:'2026-11',...purchase,knownCost:999,categories:{'<照明>':purchase}}],
    monthlySaleDurations:[{month:'2026-11',...sale,meanDays:99,categories:{'<照明>':sale}}]};
  const html=renderSalesPeriod(history,'<照明>');
  for(const text of ['&lt;照明&gt;','500円','12日','8日','未算出','原価不明','数量不明']) assert.ok(html.includes(text),text);
  for(const text of ['<照明>','999円','99日','NaN']) assert.ok(!html.includes(text),text);
  assert.ok(renderSalesPeriod(history,'不存在').includes('月別に集計できる販売・仕入実績はありません'));
});

test('desktop adds product stopping decisions while preserving separate period actuals and no global comparison',()=>{
  const panel=readFileSync(new URL('./TurnoverPanel.tsx',import.meta.url),'utf8');
  const app=readFileSync(new URL('./turnover-app.js',import.meta.url),'utf8');
  const runner=readFileSync(new URL('./turnover-runner.js',import.meta.url),'utf8');
  assert.ok(panel.includes("['period','販売期間'],['history','カテゴリー実績']"));
  assert.ok(panel.includes("aria-pressed={id==='stopping'}"));
  assert.ok(panel.includes('data-panel="period" hidden'));assert.ok(panel.includes('data-panel="history" hidden'));
  assert.ok(app.includes("active='stopping'"));assert.ok(app.includes('result.history.currentStock'));
  assert.ok(app.includes('result.stopping?.products'));assert.ok(app.includes('renderStoppingOverview'));
  assert.ok(runner.includes('actualsOnly:true'));
  for(const text of ['overview','運用比較','経営比較','inv-filter','scenario-select','renderOverview']) {
    assert.ok(!panel.includes(text),text);assert.ok(!app.includes(text),text);
  }
  for(const text of ['保有中の商品','検証・データ','試算条件']) assert.ok(panel.includes(text),text);
});

test('category results have no duplicate monthly period table or simulated policy recommendation',()=>{
  const history=analyzeHistory([{name:'照明',category:'照明',quantity:1,status:'stock',purchaseDate:'2026-01-01',purchaseCost:1000,saleStartDate:'2026-01-02'}],DEFAULT_SETTINGS,{asOf:'2026-04-01'});
  const html=renderHistory(history,{optimized:{thresholds:{照明:3}}},'照明');
  for(const text of ['月別の販売期間','比較案','従来運用','暫定の月数']) assert.ok(!html.includes(text),text);
  assert.ok(html.includes('カテゴリー別の収益'));
});

test('category actual mean and median include unclassified sales without a model group',()=>{
  const html=renderHistory({groups:[],categorySaleDurations:{未分類:{meanDays:15,medianDays:12,datedUnits:2,units:3}}},{},'未分類');
  for(const text of ['カテゴリー別の実際の販売期間','未分類','15日','12日','2点','3点']) assert.ok(html.includes(text),text);
  assert.ok(!html.includes('比較案'));
});

test('actuals data destination retains evidence and omits uncomputed model comparisons',()=>{
  const history=analyzeHistory([],DEFAULT_SETTINGS,{asOf:'2026-04-01'});
  const html=renderValidation(history,{actualsOnly:true,end:'2026-04-01',cutoff:null},{records:[]},DEFAULT_SETTINGS,{actualsOnly:true});
  assert.ok(html.includes('使用した自社実績'));assert.ok(html.includes('項目の取得状況'));
  for(const text of ['前年に選んだ期限','販売確率の期間外検証','null時点','undefined']) assert.ok(!html.includes(text),text);
});
