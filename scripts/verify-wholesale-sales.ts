import assert from 'node:assert/strict';
import {buildAnalysis} from '../lib/inventory/analysis/aggregate';
import {queryAnalysis} from '../lib/inventory/analysis/query';
import {makeAnalysisManifest,parseAnalysisShard} from '../lib/inventory/analysis/publicationFormat';
import type {AnalysisSource} from '../lib/inventory/analysis/types';
import {SOLD_OUT_MARKETS,UNLISTED_SALE_MARKETS,validateSoldOut} from '../lib/inventory/soldOutInput';

const asOf='2026-12-02T03:00:00.000Z';
const rows:AnalysisSource[]=[
  {id:'restage',market:'リステージ業者間',saleEndDate:'2026-11-27',salePrice:139150,saleCommission:18090,purchasePrice:70000,quantity:4},
  {id:'trefac',market:'トレファク業者間',saleEndDate:'2026-12-02',salePrice:266926,purchasePrice:139187,quantity:1},
  {id:'battaya',market:'バッタヤライブ',saleEndDate:'2026-12-01T15:05:00Z',salePrice:10000,saleCommission:1000,purchasePrice:8000},
  {id:'other',market:'その他の業者',saleEndDate:'2026-12-01',salePrice:12000,saleCommission:1000,purchasePrice:7000},
  {id:'retail',market:'メルカリ',saleEndDate:'2026-12-02',salePrice:999999,purchasePrice:1},
  {id:'other-wholesale',market:'業販',saleEndDate:'2026-12-02',salePrice:999999,purchasePrice:1},
  {id:'unsold',market:'バッタヤライブ',salePrice:999999,purchasePrice:1},
  {id:'deleted',market:'バッタヤライブ',saleEndDate:'2026-12-02',salePrice:999999,purchasePrice:1,deletedAt:asOf},
  {id:'future',market:'バッタヤライブ',saleEndDate:'2026-12-03',salePrice:999999,purchasePrice:1},
];
const build=buildAnalysis(rows,[],[],asOf,asOf);
function summary(start:string,end:string) {const r=queryAnalysis(build,{target:'sales',start,end});assert.equal(r.status,'ok');if(r.status!=='ok'||!r.wholesale)throw Error('missing');return r.wholesale;}
const nov=summary('2026-11-27','2026-11-27');
assert.deepEqual([nov.records,nov.sales,nov.cost,nov.profit],[1,121060,70000,51060]);
const dec=summary('2026-12-01','2026-12-02');
assert.deepEqual([dec.records,dec.sales,dec.cost,dec.profit],[3,286926,154187,132739]);
assert.equal(dec.costRate,154187/286926*100);
assert.deepEqual(dec.markets.map(row=>[row.label,row.sales,row.cost,row.profit]),[
  ['リステージ',0,0,0],['トレファク業者間',266926,139187,127739],['バッタヤ',9000,8000,1000],
  ['その他の業者',11000,7000,4000],
]);
assert.equal(dec.markets.reduce((sum,row)=>sum+row.sales!,0),dec.sales,'market rows reconcile with total');
assert.deepEqual(dec.points,[{date:'2026-12-01',sales:11000,cost:7000},{date:'2026-12-02',sales:275926,cost:147187}]);
assert.equal(SOLD_OUT_MARKETS.filter(m=>m==='その他の業者').length,1);
assert(UNLISTED_SALE_MARKETS.includes('その他の業者'));
validateSoldOut({mutationId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',inventoryId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',expectedUpdatedAt:asOf,quantity:1,name:'test',saleEndDate:'2026-12-02',externalProductId:'',market:'その他の業者',salePrice:12000,saleCommission:1000,withoutEconveniListing:true},1);
assert.equal(summary('2026-11-28','2026-11-29').records,0);
assert.equal(summary('2026-12-01','2026-12-31').points.length,2,'future days excluded');
const {manifest,shards}=makeAnalysisManifest(build);
const saleDescriptor=manifest.targets.sales[0];
assert.deepEqual(parseAnalysisShard(shards.find(s=>s.id.includes(':sales:'))!.json,saleDescriptor),build.sales,'published wholesale fields retained');
delete build.metadata.wholesaleVersion;
const old=queryAnalysis(build,{target:'sales'});assert.equal(old.status,'ok');assert(!('wholesale' in old),'old generations must not show fabricated zero');
const unknown=buildAnalysis([{id:'unknown',market:'バッタヤライブ',saleEndDate:'2026-12-02',salePrice:100}],[],[],asOf,asOf);
const result=queryAnalysis(unknown,{target:'sales'});assert.equal(result.status,'ok');if(result.status==='ok'){assert.equal(result.wholesale?.cost,null);assert.equal(result.wholesale?.profit,null);assert.equal(result.wholesale?.sales,100);}
const refund=buildAnalysis([{id:'refund',market:'バッタヤライブ',saleEndDate:'2026-12-02',salePrice:-1000,purchasePrice:-500}],[],[],asOf,asOf);
const returned=queryAnalysis(refund,{target:'sales'});if(returned.status!=='ok')throw Error('refund');assert.deepEqual([returned.wholesale?.sales,returned.wholesale?.cost,returned.wholesale?.profit],[-1000,-500,-500]);
console.log('PASS: wholesale destination allowlist, Restage fee and net Trefac contracts, saved-total cost, JST boundaries, exclusions, period trend, unknown values, refunds, old generation and publication round trip');
