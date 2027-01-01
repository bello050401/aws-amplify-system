import test from 'node:test';
import assert from 'node:assert/strict';
import {ratios,series,percent} from './ratios';
import type {Closing} from './closing';
const c:Closing={month:'2026-12',asOf:'2026-12-31',income:0,assets:[['【流動資産】',80,[['現金及び預金',30,[['普通預金',30]]],['売掛金',10],['商品',40]]],['固定資産',20]],liabilities:[['【流動負債】',50]],equity:[['株主資本',45],['新株予約権',5]]};
test('exclude inventory, avoid double counting deposits and subtract rights',()=>{
 assert.deepEqual(ratios(c).map(x=>percent(x.value)),['45.0%','160.0%','80.0%']);
});
test('missing breakdown or zero liabilities never invent ratios',()=>{
 assert.equal(ratios({...c,assets:[['流動資産',100]]})[2].value,null);
 assert.equal(ratios({...c,liabilities:[['流動負債',0]]})[1].value,null);
});
test('chronology, interim cutoff, year rollover, missing month',()=>{
 const jan={...c,month:'2027-01',asOf:'2027-01-01'};
 const s=series([jan,c,{...c,month:'2026-10',asOf:'2026-10-31'}],jan.month)[0];
 assert.equal(s.point.partial,true);assert.equal(s.delta,'前月比 0.0pt');assert.equal(s.points[1].consecutive,false);
});

test('forecast replaces only its month, includes receivable adjustment, and preserves ledger history',()=>{
 const nov={...c,month:'2026-11',asOf:'2026-11-30'};
 const forecast={closing:{...c,assets:[['【流動資産】',100,[['現金及び預金',30],['売掛金',10],['商品',40],['速報調整・売上差額',20]]],['固定資産',20]],liabilities:[['【流動負債】',60]],equity:[['株主資本',55],['新株予約権',5]]} as Closing,receivableAdjustment:20};
 const original=JSON.stringify([nov,c]);
 const result=series([nov,c],c.month,forecast);
 assert.deepEqual(result.map(x=>percent(x.point.value)),ratios(forecast.closing,20).map(x=>percent(x.value)));
 assert.deepEqual(result.map(x=>x.point.forecast),[true,true,true]);
 assert.equal(result[2].points[0].forecast,false);
 assert.equal(result[2].delta,'前月比 +20.0pt');
 assert.equal(result[2].points.length,2);
 assert.equal(JSON.stringify([nov,c]),original);
 assert.equal(series([nov,c],c.month)[2].point.value,80);
});