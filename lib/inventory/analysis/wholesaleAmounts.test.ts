import assert from 'node:assert/strict';
import {test} from 'node:test';
import {wholesaleFact} from './wholesale';
import {buildAnalysis} from './aggregate';
import {queryAnalysis} from './query';
import {wholesaleCumulative} from '../analysisUi/wholesaleCumulative';

const base={id:'kartell',name:'Kartell',market:'リステージ業者間',saleEndDate:'2026-12-11',salePrice:17944,purchasePrice:14960,quantity:2};
const fields=(saleBasis='unit',costBasis='unit',soldQuantity:unknown=2,version:unknown=1)=>({__belloWholesaleAmounts:{version,saleBasis,costBasis,soldQuantity}});
test('confirmed Kartell unit amounts reconcile summary, daily and cumulative totals',()=>{
  const row={...base,customFields:JSON.stringify(JSON.stringify(fields()))};
  assert.deepEqual(wholesaleFact(row),{market:base.market,sales:35888,cost:29920});
  const build=buildAnalysis([row],[],[],'2026-12-11T04:00:00Z','2026-12-11T04:00:00Z');
  assert.equal(build.metadata.wholesaleVersion,2);
  const result=queryAnalysis(build,{target:'sales',start:'2026-12-10',end:'2026-12-11'});
  assert.equal(result.status,'ok');
  if(result.status!=='ok')throw Error('summary missing');
  assert.deepEqual([result.wholesale?.sales,result.wholesale?.cost,result.wholesale?.profit],[35888,29920,5968]);
  assert.deepEqual(wholesaleCumulative(result.wholesale!.points).cumulative.map(p=>[p.sales,p.cost]),[[0,0],[35888,29920]]);
});
test('independent bases avoid double multiplication and deduct transaction commission once',()=>{
  for(const [saleBasis,costBasis,sales,cost] of [['total','unit',16944,29920],['unit','total',34888,14960],['total','total',16944,14960]] as const)
    assert.deepEqual(wholesaleFact({...base,saleCommission:1000,customFields:fields(saleBasis,costBasis)}),{market:base.market,sales,cost});
  assert.deepEqual(wholesaleFact(base),{market:base.market,sales:17944,cost:14960},'legacy ambiguous records unchanged');
  assert.equal(wholesaleFact({...base,market:'業販'}),undefined);
});
test('supported UNIT/SET sale provenance uses saved sale total and captured physical cost quantity',()=>{
  for(const mode of ['UNIT','SET'])assert.deepEqual(wholesaleFact({...base,quantity:0,customFields:{__belloSale:{mode,physicalQuantity:2,total:17944,unitPrice:8972,units:2,itemsPerUnit:1}}}),{market:base.market,sales:17944,cost:29920});
  assert.deepEqual(wholesaleFact({...base,customFields:{__belloSale:{physicalQuantity:5},...fields('total','total')}}),{market:base.market,sales:17944,cost:14960},'explicit confirmation overrides provenance');
});
test('missing/invalid quantities or version remain unknown, never estimated from current quantity',()=>{
  for(const quantity of [undefined,null,0,-1,1.5,'2'])assert.deepEqual(wholesaleFact({...base,customFields:{__belloWholesaleAmounts:{saleBasis:'unit',costBasis:'total',soldQuantity:quantity}}}),{market:base.market,sales:null,cost:14960});
  assert.deepEqual(wholesaleFact({...base,customFields:fields('unit','unit',2,99)}),{market:base.market,sales:null,cost:null});
  assert.equal(wholesaleFact({...base,purchasePrice:null,customFields:fields()})?.cost,null);
  assert.equal(wholesaleFact({...base,salePrice:0,customFields:fields()})?.sales,0);
  assert.equal(wholesaleFact({...base,salePrice:-100,customFields:fields()})?.sales,-200);
  assert.throws(()=>wholesaleFact({...base,salePrice:Number.MAX_SAFE_INTEGER,customFields:fields()}),/OVERFLOW/);
});
