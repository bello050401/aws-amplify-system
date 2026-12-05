import assert from 'node:assert/strict';
import {test} from 'node:test';
import {inventoryComparisonSelection,selectInventoryComparison} from './inventoryComparisonSelection';
import {initialAnalysisState,stateFromQuery,writeQuery,type AnalysisResult} from './model';
import {startAnalysisLoad} from './analysisLoad';

// Sanitized metadata from read-only production verification on 2026-12-05.
const current={status:'ok',target:'inventory',inventoryValue:{version:3,total:11608824},metadata:{coverageEnd:'2026-12-05',asOf:'2026-12-05T11:10:00.000Z',inventoryHistoryAvailableDays:['2026-11-21','2026-11-28','2026-11-29','2026-12-03','2026-12-04','2026-12-05'],inventoryHistoryComparableDays:['2026-11-29','2026-12-03','2026-12-04','2026-12-05']}} as unknown as AnalysisResult;
test('default opens the last compatible capture; incompatible weeks remain visibly unavailable',()=>{
 const selection=inventoryComparisonSelection(initialAnalysisState('2026-12-05'),current,'2026-12-05');
 assert.equal(selection.day,'2026-12-04');assert.equal(selection.latest,true);assert.equal(selection.excluded,2);
 assert.equal(selection.options.find(option=>option.label==='2週間前')?.disabled,true);
 assert.equal(selection.options.find(option=>option.label==='1日前')?.disabled,false);
 assert.deepEqual(selection.days,['2026-12-04','2026-12-03','2026-11-29']);
});
test('current only, explicit dates and legacy week links survive reload without changing the requested day',()=>{
 const state=initialAnalysisState('2026-12-05');
 for(const value of ['0','latest','2026-12-03']){
  const changed={...state,...selectInventoryComparison(value)};
  const restored=stateFromQuery(writeQuery(new URLSearchParams(),changed),'2026-12-05');
  const selection=inventoryComparisonSelection(restored,current,'2026-12-05');
  assert.equal(selection.day,value==='0'?undefined:value==='latest'?'2026-12-04':value);
 }
 const legacy=stateFromQuery(new URLSearchParams('compareWeeks=2'),'2026-12-05');
 assert.equal(inventoryComparisonSelection(legacy,current,'2026-12-05').day,'2026-11-21');
 assert.equal(inventoryComparisonSelection(state,null,'2026-12-05').request,null);
 const noHistory={...current,metadata:{...(current as Extract<AnalysisResult,{status:'ok'}>).metadata,inventoryHistoryComparableDays:[]}} as AnalysisResult;
 assert.equal(inventoryComparisonSelection(state,noHistory,'2026-12-05').request,null);
});
test('stalled, rejected and superseded reads settle safely and retry can complete',async()=>{
 const results:AnalysisResult[]=[];
 startAnalysisLoad(()=>new Promise(()=>{}),{target:'inventory'},value=>results.push(value),5);
 await new Promise(resolve=>setTimeout(resolve,15));assert.deepEqual(results,[{status:'error'}]);
 startAnalysisLoad(()=>{throw Error('sync');},{target:'inventory'},value=>results.push(value));
 await new Promise(resolve=>setImmediate(resolve));assert.equal(results.length,2);
 let finish!:(value:AnalysisResult)=>void;
 const cancel=startAnalysisLoad(()=>new Promise(resolve=>finish=resolve),{target:'inventory'},value=>results.push(value));
 await Promise.resolve();cancel();finish(current);await Promise.resolve();assert.equal(results.length,2);
 startAnalysisLoad(async()=>current,{target:'inventory'},value=>results.push(value));
 await new Promise(resolve=>setImmediate(resolve));assert.equal(results[2],current);
});
