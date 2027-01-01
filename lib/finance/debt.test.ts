import {test} from 'node:test';
import assert from 'node:assert/strict';
import {debtAt,debtSeries} from './debt';
import {type Closing,endOf} from './closing';
import type {Flash} from './flash';
const bs:Closing={month:'2026-12',asOf:'2026-12-31',income:0,assets:[['【流動資産】',300,[['現金及び預金',100,[['普通預金',100]]],['商品',200]]]],liabilities:[['流動負債',300,[['短期借入金',100],['買掛金',200]]],['長期借入金',200]],equity:[]};
const ledger=Array.from({length:12},(_,i)=>({month:'2026-'+String(i+1).padStart(2,'0'),revenue:i<9?50:20,costOfSales:5,operatingExpenses:10,netIncome:0,depreciation:5}));
const f:Flash={month:bs.month,asOf:'2027-01-01',revenue:50,cost:5,items:[['費用',10,10,10,'既知']],freight:{posted:0,base:[['2026-10',100,0]]},notes:[]};
test('Fiscal October boundary, nested cash, non-loan exclusion and annual denominator',()=>{
 const r=debtAt(bs,ledger,[],'fiscal');
 assert.equal(r.annual,120);assert.equal(r.cash,100);assert.equal(r.debt,300);
 assert.deepEqual(r.values.map(x=>x.text),['2.50年','1.67年']);
 assert.equal(debtAt(bs,ledger,[],'annual').annual,390);
 assert.equal(debtAt(bs,ledger.filter((_,i)=>i!==4),[],'annual').values[0].text,'データ不足');
});
test('Flash replaces recorded month once until verified close',()=>{
 const p=debtAt(bs,ledger,[f],'fiscal');
 assert.equal(p.annual,240);assert.equal(p.provisional,true);
 assert.equal(debtAt(bs,ledger,[{...f,final:{date:'2027-01-10',revenue:20,cost:5,expenses:10,evidence:'closed'}}],'fiscal').annual,120);
});
test('No fabricated years on loss, partial, missing month, or missing cash',()=>{
 assert.equal(debtAt(bs,ledger.map(r=>({...r,revenue:0})),[],'fiscal').values[0].text,'返済原資不足');
 assert.equal(debtAt({...bs,asOf:'2026-12-02'},ledger,[],'fiscal').annual,null);
 assert.equal(debtAt(bs,ledger.slice(10),[],'fiscal').annual,null);
 assert.equal(debtAt({...bs,assets:[]},ledger,[],'fiscal').values[1].value,null);
 assert.equal(debtAt({...bs,assets:[['預金',350]]},ledger,[],'fiscal').values[1].value,0);
});
test('Cross-year window uses prior October, no bridge across gaps',()=>{
 const jan={...bs,month:'2027-01',asOf:endOf('2027-01')};
 const x=debtSeries([jan,{...bs,month:'2026-11',asOf:'2026-11-30'}],jan.month,[...ledger,{...ledger[0],month:jan.month}],[],'fiscal')[0];
 assert.equal(x.point.annual,210);assert.equal(x.point.consecutive,false);
});
