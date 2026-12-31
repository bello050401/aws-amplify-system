import assert from 'node:assert/strict';
import {buildAnalysis} from '../lib/inventory/analysis/aggregate';
import {queryAnalysis} from '../lib/inventory/analysis/query';
import {fixtureInventory,fixtureLot,fixtureAssignment,analysisFixtureWorkflow} from '../lib/inventory/analysis/fixtures';
import {dailyPurchaseRequest,dailyPurchaseResult} from '../lib/inventory/analysisUi/dailyPurchase';
import type {AnalysisBuild,AnalysisSource} from '../lib/inventory/analysis/types';
const asOf='2026-12-03T03:00:00.000Z';
const yahoo={__yahooPurchaseImport:{auctionId:'same-source',date:'2026-11-01',quantity:2,itemTotal:1000,shipping:300}};
const rows:AnalysisSource[]=[
  fixtureInventory('sold-root',0,900,{categoryId:'sold',saleEndDate:'2026-12-01',customFields:yahoo}),
  fixtureInventory('duplicate-import',2,900,{customFields:yahoo}),
  fixtureInventory('split',1,900,{customFields:{...yahoo,__belloStockSplit:{sourceInventoryId:'sold-root',mutationId:'split-1',operation:'STOCK_SPLIT'}}}),
  fixtureInventory('manual',0,2000,{transactionType:'買受',transactionDate:'2026-11-02',purchaseQuantity:3,saleEndDate:'2026-12-01'}),
  fixtureInventory('manual-unknown',100,2000,{transactionType:'買受',transactionDate:'2026-11-02'}),
  fixtureInventory('zero',0,0,{transactionType:'買受',transactionDate:'2026-11-03',purchaseQuantity:1}),
  fixtureInventory('not-purchase',1,900,{transactionType:'委託',transactionDate:'2026-11-03',purchaseQuantity:1}),
  fixtureInventory('jst-boundary',0,100,{transactionType:'買受',transactionDate:'2026-10-31T15:00:00Z',purchaseQuantity:1}),
  fixtureInventory('future-time',1,100,{transactionType:'買受',transactionDate:'2026-12-03T04:00:00Z',purchaseQuantity:1}),
];
const build=buildAnalysis(rows,analysisFixtureWorkflow,[fixtureLot('return','2026-11-04',1,500,{operation:'return',originalLotId:'YAHOO_PURCHASE:same-source'})],asOf,asOf);
const req=dailyPurchaseRequest('2026-11');
const take=(model:AnalysisBuild)=>{const result=queryAnalysis(model,req);assert.equal(result.status,'ok');if(result.status!=='ok')throw Error('missing');return result;};
const result=take(build);
assert.equal(result.summary.amount,6900); // 1300 + 6000 + 100 - 500; unknown stays excluded.
assert.equal(result.summary.unknown.amount,1);
assert.equal(result.summary.unknown.quantity,1);
assert.equal(result.summary.records,6);
assert.equal(result.acquisitionDaily!.points.reduce((n,p)=>n+p.amount,0),result.summary.amount);
assert.equal(result.acquisitionDaily!.points[0].amount,1400);
assert.equal(result.acquisitionDaily!.points.find(p=>p.date==='2026-11-03')!.amount,0);
assert.equal(result.acquisitionDaily!.points.find(p=>p.date==='2026-11-04')!.returns,500);
assert.equal(result.acquisitionDaily!.unlocatedRecords,0); // Undated founding records are outside the dated audit.
assert.equal(dailyPurchaseResult('2026-10',result).status,'error');
const old=structuredClone(build);delete old.metadata.acquisitionDailyVersion;
assert.equal(queryAnalysis(old,req).status,'missing');
assert.equal(dailyPurchaseResult('2026-11',{...result,acquisitionDaily:undefined}).status,'missing');
const future=queryAnalysis(build,dailyPurchaseRequest('2026-12'));assert.equal(future.status,'ok');if(future.status==='ok')assert.equal(future.summary.records,0);
const duplicate=structuredClone(build);duplicate.acquisitions.push(duplicate.acquisitions[0]);assert.equal(queryAnalysis(duplicate,req).status,'error');
const explicit=buildAnalysis([fixtureInventory('m',0,999,{transactionType:'買受',transactionDate:'2026-11-02',purchaseQuantity:8})],analysisFixtureWorkflow,[fixtureLot('reviewed','2026-11-02',8,1234),fixtureAssignment('m',null,{lotState:'confirmed',lotId:'fixture-supplier:reviewed'})],asOf,asOf);
assert.equal(take(explicit).summary.amount,1234);assert.equal(take(explicit).summary.records,1);
assert.equal(take(explicit).acquisitionDaily!.total!.amount,1234);assert.equal(take(explicit).acquisitionDaily!.total!.unknownAmount,0);
console.log('Daily purchase costs verified: month history, sold roots, import/split dedupe, JST cutoff, manual original quantity, known zero, unknown, returns, version gate and wrong-period rejection.');
