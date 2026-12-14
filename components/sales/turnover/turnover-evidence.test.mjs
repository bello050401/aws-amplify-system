import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeHistory,validateHistory,DEFAULT_SETTINGS} from './turnover-stats.js';
import {pageSourceRows,renderHistory,renderValidation,renderMonthlySaleDurations} from './turnover-evidence.js';

const sourceRows=[
  {id:'sold',name:'<img src=x onerror=alert(1)>',category:'照明',quantity:1,purchaseDate:'2024-01-01',saleStartDate:'2024-01-03',status:'sold',
    saleDate:'2024-06-01',channel:'retail',purchaseCost:10000,salePrice:25000,fee:null,maintenance:0,shipping:1000},
  {id:'stock',name:'ライト',category:'照明',quantity:1,purchaseDate:'2024-01-02',saleStartDate:'2024-01-04',status:'stock',purchaseCost:10000}
];
const opts={asOf:'2024-09-01'};
const history=analyzeHistory(sourceRows,DEFAULT_SETTINGS,opts);
test('historical table distinguishes censored inventory, distributions and monetary denominators',()=>{
  const html=renderHistory(history,{},'照明');
  for (const label of ['販売開始時からの滞留率','年間スペース収益','通常販売済','業者販売済','実質商品利益計',
    '12か月までの制限平均販売期間','月初の対象','実売価格帯別','チャネル不明']) assert.ok(html.includes(label),label);
  assert.ok(html.includes('未算出'));
  assert.ok(!html.includes('NaN'));
});
test('validation exposes missing/observed field counts, chronology, sample and data safely',()=>{
  const v=validateHistory(sourceRows,DEFAULT_SETTINGS,opts);
  const html=renderValidation(history,v,{records:sourceRows,sources:[{name:'台帳 <private>'}]},DEFAULT_SETTINGS,{});
  for (const label of ['2024-06-01','2024-09-01','Brier','通常販売予測','数量不明','メンテナンス費','対象明細数',
    '&lt;img src=x onerror=alert(1)&gt;','台帳 &lt;private&gt;']) assert.ok(html.includes(label),label);
  assert.ok(!html.includes('<img'));assert.ok(!html.includes('NaN'));
});
test('source evidence exposes each record once and supports search over the last page',()=>{
  const rows=Array.from({length:102},(_,i)=>({id:'ID'+i,name:'照明'+i,brand:i===100?'É':'Other',category:'照明'}));
  assert.equal(pageSourceRows(rows).rows.length,50);
  assert.deepEqual(pageSourceRows(rows,'',2).rows.map(r=>r.id),['ID100','ID101']);
  assert.equal(pageSourceRows(rows,'ｉｄ１００',3).rows[0].id,'ID100');
  assert.equal(pageSourceRows(rows,'存在しない').count,0);
});

test('monthly duration keeps closed month, mean and median, exclusions and category channels explicit',()=>{
  const category={units:3,datedUnits:2,recordCount:2,meanDays:12,medianDays:8,missingStartUnits:1,invalidDateUnits:0,channels:{retail:{units:2,datedUnits:2,meanDays:12,medianDays:8}}};
  const history={monthlySaleDurations:[{month:'2026-11',...category,meanDays:99,categories:{照明:category}}]};
  const html=renderMonthlySaleDurations(history,'照明');
  for (const text of ['2026-11','12日','8日','販売終了月','開始日欠損','日付不整合','通常販売','業者間販売','チャネル不明','対象：照明']) assert.ok(html.includes(text),text);
  assert.ok(!html.includes('99日'));
  assert.ok(renderMonthlySaleDurations(history,'').includes('99日'));
});

test('policy replay exposes independent dates, profit uncertainty and residual value',()=>{
  const baseline={operatingProfit:null,contribution:100,endingBook:200,endingRecovery:150,missingCosts:['固定費']};
  const selected={operatingProfit:null,contribution:130,endingBook:100,endingRecovery:75,missingCosts:['配送費']};
  const html=renderValidation(history,{policyBacktest:{status:'incomplete',trainStart:'2024-01-01',cutoff:'2024-12-31',end:'2025-12-31',threshold:3,
    trainOpportunities:20,testOpportunities:10,test:{baseline,selected},notes:['<不確か>']}},{records:sourceRows},DEFAULT_SETTINGS,{});
  for(const text of ['2024-01-01','2024-12-31','2025-12-31','30円','期末の回収見込','未確認条件あり','&lt;不確か&gt;','再試算','固定費・配送費']) assert.ok(html.includes(text),text);
  assert.ok(!html.includes('NaN'));
});
