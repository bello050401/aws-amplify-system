import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeHistory,validateHistory,DEFAULT_SETTINGS} from './turnover-stats.js';
import {pageSourceRows,renderHistory,renderValidation} from './turnover-evidence.js';

const sourceRows=[
  {id:'sold',name:'<img src=x onerror=alert(1)>',category:'照明',quantity:1,purchaseDate:'2024-01-01',status:'sold',
    saleDate:'2024-06-01',channel:'retail',purchaseCost:10000,salePrice:25000,fee:null,maintenance:0,shipping:1000},
  {id:'stock',name:'ライト',category:'照明',quantity:1,purchaseDate:'2024-01-02',status:'stock',purchaseCost:10000}
];
const opts={asOf:'2024-09-01'};
const history=analyzeHistory(sourceRows,DEFAULT_SETTINGS,opts);
test('historical table distinguishes censored inventory, distributions and monetary denominators',()=>{
  const html=renderHistory(history,{},'照明');
  for (const label of ['仕入時からの滞留率','年間スペース収益','通常販売済','業者販売済','実質商品利益計',
    '12か月までの制限平均保有','月初の対象','実売価格帯別','チャネル不明']) assert.ok(html.includes(label),label);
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
