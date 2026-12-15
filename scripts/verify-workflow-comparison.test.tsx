import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {buildInventoryValue} from '../lib/inventory/inventoryValue';
import {workflowComparison} from '../lib/inventory/analysisUi/workflowComparison';
import {InventoryValueReport} from '../app/inventory/(protected)/sales/InventoryValuePanel';
(globalThis as unknown as {React:typeof React}).React=React;
const categories=[{id:'repair',name:'補修待ち'},{id:'photo',name:'撮影待ち'}];
const capture=(quantity:number,price:number|null=100)=>buildInventoryValue([{id:'one',quantity,purchasePrice:price,categoryId:'repair'}],categories,'2026-12-11T03:00:00Z');

test('workflow compares per-status values, ratios and deltas for quantity and amount',()=>{
  const current=capture(3),prior=capture(2);
  for(const metric of ['amount','quantity'] as const){
    const result=workflowComparison(current,prior,metric),row=result.rows.find(row=>row.key==='repair')!;
    assert.equal(row.current.value,metric==='amount'?300:3);
    assert.equal(row.prior.value,metric==='amount'?200:2);
    assert.equal(row.change,metric==='amount'?100:1);
    assert.equal(row.current.percent,100);assert.equal(row.points,0);
  }
  const moved=buildInventoryValue([{id:'one',quantity:1,purchasePrice:100,categoryId:'repair'},{id:'two',quantity:1,purchasePrice:100,categoryId:'photo'}],categories,current.asOf);
  assert.equal(workflowComparison(moved,prior,'amount').rows[0].points,-50);
});
test('unknown capture, missing groups, empty denominator and legacy scope do not invent deltas',()=>{
  const current=capture(3),unknown=capture(2,null);
  assert.equal(workflowComparison(current,unknown,'amount').change,null);
  assert.equal(workflowComparison(current,unknown,'amount').rows[0].prior.value,null);
  assert.equal(workflowComparison(current,unknown,'quantity').change,1);
  assert.equal(workflowComparison(current,{...current,groups:[]},'quantity').rows[0].change,null);
  assert.equal(workflowComparison(current,capture(0),'amount').rows[0].points,null);
  assert.equal(workflowComparison(current,{...current,version:2},'amount').change,null);
});
test('report uses the same chosen historical day in both workflow sections',()=>{
  const html=renderToStaticMarkup(<InventoryValueReport view={{status:'ok',value:capture(3)}} comparison={{day:'2026-11-30',prior:capture(2)}}/>);
  assert.match(html,/作業状況別の在庫金額の比較/);assert.match(html,/作業状況別の在庫数量の比較/);
  assert.equal((html.match(/比較日 2026\/11\/30/g)??[]).length,2);
  assert.match(html,/\+¥100/);assert.match(html,/\+1点/);assert.match(html,/0.0pt/);
});
test('missing, loading and failed historical workflow data keep current values without fake zero comparison',()=>{
  for(const status of ['missing','loading','error','expired'] as const){
    const html=renderToStaticMarkup(<InventoryValueReport view={{status:'ok',value:capture(3)}} comparison={{day:'2026-11-30',prior:null,status}}/>);
    assert.match(html,/比較日 2026\/11\/30/);assert.match(html,/¥300/);assert.doesNotMatch(html,/合計の増減/);
  }
});

test('amount rows show summed units, including unpriced units and zero-stock stages',()=>{
  const value=buildInventoryValue([{id:'a',quantity:3,purchasePrice:100,categoryId:'repair'},{id:'b',quantity:4,purchasePrice:null,categoryId:'repair'}],categories,'2026-12-11T03:00:00Z');
  assert.equal(value.count,2);
  const html=renderToStaticMarkup(<InventoryValueReport view={{status:'ok',value}}/>);
  const amount=html.split('<details')[0].replace(/<[^>]+>/g,'');
  assert.match(amount,/補修待ち¥300（7点）/);
  assert.match(amount,/撮影待ち¥0（0点）/);
  const unknown=renderToStaticMarkup(<InventoryValueReport view={{status:'ok',value:capture(8,null)}}/>).split('<details')[0].replace(/<[^>]+>/g,'');
  assert.match(unknown,/補修待ち—（8点）/);
});

test('comparison amounts retain each capture quantity and missing groups stay unknown',()=>{
  const current=capture(7),prior=capture(4,null);
  const result=workflowComparison(current,prior,'amount');
  assert.equal(result.rows[0].prior.value,null);
  assert.equal(result.rows[0].prior.quantity,4);
  assert.equal(workflowComparison(current,{...prior,groups:[]},'amount').rows[0].prior.quantity,null);
  const render=(history:typeof prior)=>renderToStaticMarkup(<InventoryValueReport view={{status:'ok',value:current}} comparison={{day:'2026-11-30',prior:history}}/>).split('<details')[0].replace(/<[^>]+>/g,'');
  assert.match(render(prior),/補修待ち—（4点）—¥700（7点）/);
  assert.match(render({...prior,groups:[]}),/補修待ち—（点数未確認）—¥700（7点）/);
});
