import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildSync} from 'esbuild';
import {createRequire} from 'node:module';
import {renderToStaticMarkup} from 'react-dom/server';
import React from 'react';

const require=createRequire(import.meta.url);
const source=buildSync({entryPoints:['components/inventory/PendingPaymentPanel.tsx'],bundle:true,write:false,platform:'node',format:'cjs',jsx:'automatic',packages:'external'}).outputFiles[0].text;
const module={exports:{}};
new Function('module','exports','require',source)(module,module.exports,require);
const render=props=>renderToStaticMarkup(React.createElement(module.exports.PendingPaymentPanel,props));

test('desktop unpaid panel displays global snapshot amount, count, date and scope',()=>{
  const html=render({summary:{count:3,totalSales:162232,unknownPriceCount:0},asOf:'2026-12-15T02:00:00Z'});
  for(const expected of ['未入金合計','入金待ち・全期間','¥162,232','3件','月・一覧の検索条件には連動しません','2026/12/15','11:00'])assert.ok(html.includes(expected),expected);
});
test('partial and entirely missing prices never appear as a complete total',()=>{
  const partial=render({summary:{count:3,totalSales:162232,unknownPriceCount:1}});
  for(const expected of ['¥162,232','登録済み価格の小計','価格未登録 1件','合計未確定'])assert.ok(partial.includes(expected),expected);
  const unknown=render({summary:{count:3,totalSales:0,unknownPriceCount:3}});
  assert.ok(unknown.includes('—'));assert.ok(!unknown.includes('¥0'));assert.ok(unknown.includes('価格未登録 3件'));
});
test('zero, absent, invalid and failed snapshots remain distinct',()=>{
  assert.ok(render({summary:{count:0,totalSales:0,unknownPriceCount:0}}).includes('¥0'));
  for(const summary of [undefined,null,{count:0,totalSales:123,unknownPriceCount:0}]){
    const html=render({summary});assert.ok(html.includes('未集計'));assert.ok(html.includes('—'));assert.ok(!html.includes('¥0'));
  }
  assert.ok(render({error:true}).includes('取得できませんでした'));
});
