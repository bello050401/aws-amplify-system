import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildTurnoverReport,turnoverSnapshotToken} from './report.ts';
import {createTurnoverReportService} from './reportServiceCore.ts';
import {calculateTurnover,turnoverSettings} from '../../../components/sales/turnover/turnover-calculation.js';

const data={schemaVersion:1,extractedAt:'2026-12-01T01:00:00Z',asOf:'2026-12-01',
  records:[{id:'a',name:'chair',brand:null,category:'ダイニングチェア',status:'sold',quantity:1,channel:'retail',
    purchaseDate:'2026-01-01',saleStartDate:'2026-01-02',saleEndDate:'2026-02-02',saleDate:'2026-02-02',
    purchaseCost:10000,salePrice:30000,currentPrice:null,fee:null,shipping:null,maintenance:null},
  {id:'b',name:'stock chair',brand:null,category:'ダイニングチェア',status:'stock',quantity:1,channel:'unknown',
    purchaseDate:'2026-02-01',saleStartDate:'2026-02-03',saleEndDate:null,saleDate:null,
    purchaseCost:10000,salePrice:null,currentPrice:25000,fee:null,shipping:null,maintenance:null}],
  settingsEvidence:{values:{},notes:[],sources:[]},coverage:{sourceRows:2,retainedRows:2},notes:[]};
const saved={revision:0,overrides:{months:2}};
const base=buildTurnoverReport(data,saved,'admin-a',turnoverSnapshotToken(data,saved));

test('compact native report uses exactly the web settings and calculation, retaining missing monetary values',()=>{
  const settings=turnoverSettings(data.settingsEvidence,saved.overrides);
  const web=calculateTurnover({records:data.records,settings,asOf:data.asOf,financialEvidence:data.settingsEvidence,manualKeys:Object.keys(saved.overrides)});
  assert.equal(base.schemaVersion,1);
  assert.equal(base.owner,'admin-a');
  assert.equal(base.settings.months,2);
  assert.equal(base.simulation.scenarios.length,12);
  for(const key of ['revenue','contribution','operatingProfit','economicContribution','endingCash'])
    assert.equal(base.simulation.baseline.metrics[key],web.simulation.baseline.metrics[key]);
  assert.equal(base.simulation.baseline.metrics.operatingProfit,null);
  assert.deepEqual(base.simulation.optimized.thresholds,web.simulation.optimized.thresholds);
  assert.deepEqual(base.history.monthlySaleDurations,web.history.monthlySaleDurations);
  assert.deepEqual(base.verification.monetary,web.verification.monetary);
  assert.deepEqual(base.simulation.candidates[0].comparisons.map(v=>v.delta),web.simulation.candidates[0].comparisons.map(v=>v.delta));
  for(const key of ['records','stock','productProfiles','unresolvedStock'])assert.equal(Object.hasOwn(base.history,key),false);
  assert.equal(Object.hasOwn(base,'records'),false);
  assert.equal(Object.hasOwn(base.simulation.candidates[0],'purchaseDate'),false);
});

test('snapshot is stable across cold loads and property order, and invalidates for source or settings changes',()=>{
  const token=turnoverSnapshotToken(data,saved);
  const fresh=JSON.parse(JSON.stringify({...data,extractedAt:'2026-12-01T02:00:00Z'}));
  fresh.records=fresh.records.map(row=>Object.fromEntries(Object.entries(row).reverse()));
  assert.equal(turnoverSnapshotToken(fresh,{overrides:saved.overrides,revision:0}),token);
  fresh.records[0].salePrice++;
  assert.notEqual(turnoverSnapshotToken(fresh,saved),token);
  assert.notEqual(turnoverSnapshotToken(data,{...saved,revision:1}),token);
  assert.notEqual(turnoverSnapshotToken(data,{...saved,overrides:{months:3}}),token);
});

test('compact purchase summary affects snapshot and is used directly without duplicating inventory-row purchases',()=>{
 const purchaseHistory={monthlyPurchases:[{month:'2026-01',units:7,recordCount:2,costKnownUnits:7,missingCostUnits:0,
   missingQuantityRecords:0,knownCost:70000,totalCost:70000,categories:{}}],monthlyPurchaseExclusions:{}};
 const input={...data,purchaseHistory},token=turnoverSnapshotToken(input,saved);
 const result=buildTurnoverReport(input,saved,'a',token,undefined,{actualsOnly:true});
 assert.deepEqual(result.history.monthlyPurchases,purchaseHistory.monthlyPurchases);
 assert.notEqual(token,turnoverSnapshotToken(data,saved));
 assert.notEqual(token,turnoverSnapshotToken({...input,purchaseHistory:{...purchaseHistory,monthlyPurchases:[]}},saved));
 assert.equal(token,turnoverSnapshotToken({...input,purchaseHistory:JSON.parse(JSON.stringify(purchaseHistory)),extractedAt:'2026-12-02T00:00:00Z'},saved));
});

test('owner cache coalesces work, checks settings on every read, invalidates snapshot and paginates compact stock',async()=>{
  let source=data,settings=saved,builds=0,settingsReads=0;
  const load=createTurnoverReportService({loadData:async()=>source,loadSettings:async()=>{settingsReads++;return settings;},
    build:(_d,_s,owner,token)=>{builds++;return {...base,owner,snapshot:{...base.snapshot,token,settingsRevision:_s.revision}};}});
  const [a,b]=await Promise.all([load('admin-a',0,1),load('admin-a',0,1)]);
  assert.equal(builds,1);assert.equal(a.snapshot.token,b.snapshot.token);assert.equal(a.simulation.stockLimit,1);
  await load('admin-a');assert.equal(builds,1);assert.equal(settingsReads,3);
  const other=await load('admin-b');assert.equal(other.owner,'admin-b');assert.equal(builds,2);
  settings={revision:1,overrides:{months:3}};
  const changed=await load('admin-a');assert.equal(builds,3);assert.notEqual(changed.snapshot.token,a.snapshot.token);
  source={...data,records:data.records.map(r=>({...r,currentPrice:24000}))};
  assert.notEqual((await load('admin-a')).snapshot.token,changed.snapshot.token);assert.equal(builds,4);
  const empty=await load('admin-a',1,1);assert.equal(empty.simulation.candidates.length,0);
  assert.equal(empty.simulation.stockTotal,1);
  await assert.rejects(load('admin-a',2),/INVALID_PAGE/);
  await assert.rejects(load('',0),/OWNER_REQUIRED/);
  await assert.rejects(load('admin-a',0,1001),/INVALID_PAGE/);
});

test('timeout and payload bounds reject without caching partial results or leaking raw source',async()=>{
  const never=createTurnoverReportService({loadData:()=>new Promise(()=>{}),loadSettings:async()=>saved,timeoutMs:5});
  await assert.rejects(never('a'),/REPORT_TIMEOUT/);
  let clock=0;
  const elapsed=createTurnoverReportService({loadData:async()=>data,loadSettings:async()=>saved,now:()=>clock,
    build:(_d,_s,_o,_t,checkpoint)=>{clock+=25000;checkpoint();return base;}});
  await assert.rejects(elapsed('a'),/REPORT_TIMEOUT/);
  const oversized=createTurnoverReportService({loadData:async()=>data,loadSettings:async()=>saved,
    build:()=>({...base,simulation:{...base.simulation,notes:['x'.repeat(4*1024*1024)]}})});
  await assert.rejects(oversized('a'),/REPORT_TOO_LARGE/);
});

test('shared simulation observes server deadline checkpoints inside policy work',()=>{
  let checkpoints=0;
  assert.throws(()=>buildTurnoverReport(data,saved,'a','token',()=>{if(++checkpoints>8)throw Error('deadline');}),/deadline/);
  assert.ok(checkpoints>8);
});

test('the same owner can open actuals and a legacy simulation without mixing their pages',async()=>{
  const modes=[];
  const load=createTurnoverReportService({loadData:async()=>data,loadSettings:async()=>saved,
    build:(...args)=>{modes.push(args[5].actualsOnly);return buildTurnoverReport(...args);}});
  const [actuals,legacy]=await Promise.all([load('admin-a',0,1,true),load('admin-a',0,1)]);
  assert.equal(actuals.simulation.actualsOnly,true);
  assert.equal(actuals.simulation.scenarios.length,0);
  assert.equal(legacy.simulation.scenarios.length,12);
  assert.equal((await load('admin-a',1,1,true)).simulation.stockOffset,1);
  assert.equal((await load('admin-a')).simulation.scenarios.length,12);
  assert.deepEqual(modes.sort(),[false,true]);
});

test('actuals-only report skips policy work, keeps factual incomplete stock and purchase totals, and leaves full clients unchanged',()=>{
 const input={...data,records:[...data.records,{...data.records[1],id:'missing',quantity:null,purchaseCost:null},
   {...data.records[1],id:'unclassified',category:null,name:'商品A',purchaseCost:null}]};
 let checkpoints=0;
 const actual=buildTurnoverReport(input,saved,'a','actual',()=>{checkpoints++;},{actualsOnly:true});
 assert.equal(checkpoints,3);assert.equal(actual.simulation.actualsOnly,true);assert.equal(actual.verification.actualsOnly,true);
 assert.equal(actual.simulation.baseline,null);assert.deepEqual(actual.simulation.scenarios,[]);
 assert.equal(actual.simulation.stockTotal,3);assert.equal(actual.simulation.candidates.find(r=>r.id==='missing').quantity,null);
 assert.equal(actual.simulation.candidates.find(r=>r.id==='unclassified').cost,null);
 assert.equal(actual.simulation.candidates[0].saleStartDate,'2026-02-03');
 assert.equal(actual.history.monthlyPurchases[0].totalCost,10000);
 assert.equal(actual.history.monthlyPurchases[1].totalCost,null);
 assert.equal(actual.history.monthlyPurchases[1].categories['未分類'].totalCost,null);
 assert.equal(actual.history.monthlyPurchaseExclusions.unclassified.recordCount,0);
 assert.equal(Object.hasOwn(actual.history,'currentStock'),false);
 assert.equal(base.simulation.actualsOnly,undefined);assert.equal(base.simulation.scenarios.length,12);
});
