import test from 'node:test';
import assert from 'node:assert/strict';
import {blocks,matching,validateSupplement,endOf,startOf,type Supplement} from './closing';
import type {FinanceSnapshot} from './model';
const data:Supplement={startedAt:'2024-02-22T00:00:00Z',checkedAt:'2024-02-22T00:01:00Z',warning:'確認中',closings:[{
 month:'2024-02',asOf:'2024-02-22',assets:[['流動資産',99,[['売掛金',100],['貸倒引当金',-1]]]],liabilities:[['未払金',19]],equity:[['株主資本',80]],income:-5
}]};
test('statement uses fiscal start, signed allowance and separate loss memo',()=>{
 const c=validateSupplement(data).closings[0];
 assert.equal(startOf(c.month),'2023-10-01');
 assert.equal(endOf(c.month),'2024-02-29');
 assert.deepEqual(blocks(c).map(b=>b.total),[99,19,80]);
 assert.equal(blocks(c)[2].rows.at(-1)?.value,-5);
});
test('reject early bank read, duplicates and wrong subtotals',()=>{
 assert.throws(()=>validateSupplement({...data,checkedAt:'2024-02-22T00:00:59Z'}));
 assert.throws(()=>validateSupplement({...data,closings:data.closings.concat(data.closings)}));
 assert.throws(()=>validateSupplement({...data,closings:[{...data.closings[0],assets:[['現金',99,[['明細',98]]]]}]}));
 assert.throws(()=>validateSupplement({...data,closings:[{...data.closings[0],assets:[['商品',101]]}]}));
});
test('hide stale warning and stale partial statement after a newer ledger',()=>{
 const view=matching(data,{source:{observedAt:'2024-02-23T00:00:00Z'},ledger:{asOf:'2024-02-23',balanceSheets:[{month:'2024-02',assets:99,liabilities:19,equity:80}]}} as FinanceSnapshot);
 assert.equal(view.warning,'');assert.deepEqual(view.closings,[]);
});
