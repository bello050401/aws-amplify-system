import test from 'node:test';
import assert from 'node:assert/strict';
import {flashView,validateFlash,type Flash} from './flash';
const draft:Flash={month:'2026-12',asOf:'2027-01-01',revenue:10000,cost:4000,notes:[],items:[['支出',2000,1500,2500,'明細']],freight:{base:[['2026-10',1000,20],['2026-11',2000,80]],posted:100}};
test('average rates, subtract booked freight once, invert cost interval',()=>{
 const v=flashView(validateFlash([draft])[0]);
 assert.deepEqual(v.freight,[300,200,400]);assert.equal(v.profit,3800);
 assert.deepEqual([v.min,v.max],[3200,4400]);
 assert.equal(flashView({...draft,freight:{...draft.freight,posted:500}}).profit,4000);
});
test('closed month uses actuals and retains forecast',()=>{
 const final={date:'2027-01-12',evidence:'月次締め確認',revenue:9800,cost:4000,expenses:2300};
 const v=flashView(validateFlash([{...draft,final}])[0]);
 assert.equal(v.profit,3500);assert.equal(v.projected,3800);
 assert.throws(()=>validateFlash([{...draft,final:{...final,evidence:''}}]));
 assert.throws(()=>validateFlash([draft,draft]));
 assert.throws(()=>validateFlash([{...draft,freight:{posted:0,base:[['2026-11',0,20]]}}]));
});
