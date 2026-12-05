import assert from 'node:assert/strict';
import {test} from 'node:test';
import {inventoryComparisonSelection,selectInventoryComparison} from './inventoryComparisonSelection';
import {initialAnalysisState,matchingAnalysisResult,stateFromQuery,writeQuery,type AnalysisResult} from './model';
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

test('archive and original selections remain distinct, and native current-basis captures take priority',()=>{
 const anchor={...current,metadata:{...(current as Extract<AnalysisResult,{status:'ok'}>).metadata,
  inventoryHistoryAvailableDays:['2026-11-05','2026-11-21','2026-12-04'],inventoryHistoryComparableDays:['2026-11-05','2026-11-21','2026-12-04'],
  inventoryHistoryOriginalDays:['2026-11-21','2026-12-04'],inventoryHistoryOriginalComparableDays:['2026-12-04'],inventoryHistoryV3ArchiveDays:['2026-11-05','2026-11-21','2026-12-04']}} as AnalysisResult;
 const state={...initialAnalysisState('2026-12-05'),...selectInventoryComparison('2026-11-21')};
 assert.deepEqual(inventoryComparisonSelection(state,anchor,'2026-12-05').request,{target:'inventory',daily:'2026-11-21',historyBasis:'current-v3'});
 assert.deepEqual(inventoryComparisonSelection({...state,inventoryCompareOriginal:true},anchor,'2026-12-05').request,{target:'inventory',daily:'2026-11-21'});
 assert.deepEqual(inventoryComparisonSelection({...state,...selectInventoryComparison('2026-12-04')},anchor,'2026-12-05').request,{target:'inventory',daily:'2026-12-04'});
 assert.deepEqual(inventoryComparisonSelection(state,anchor,'2026-12-05').originalDays,['2026-12-04','2026-11-21']);
 const originalState={...state,inventoryCompareOriginal:true};
 assert.equal(stateFromQuery(writeQuery(new URLSearchParams(),originalState),'2026-12-05').inventoryCompareOriginal,true);
});

test('reconstructed detail URL preserves namespace, and transport cannot silently return old-basis data',()=>{
 const state=initialAnalysisState('2026-12-05');state.tab='inventory';
 state.slice={dimension:'category',key:'chair',label:'椅子',request:{target:'inventory',daily:'2026-11-21',historyBasis:'current-v3',generation:'2026-11-20T16:00:00.000Z'}};
 assert.deepEqual(stateFromQuery(writeQuery(new URLSearchParams(),state),'2026-12-05').slice,state.slice);
 assert.deepEqual(matchingAnalysisResult({target:'inventory',daily:'2026-12-05',historyBasis:'current-v3'},current),{status:'error'});
 const old={...current,inventoryValue:{version:2},metadata:{...(current as Extract<AnalysisResult,{status:'ok'}>).metadata,accuracy:'reference-reconstructed',inventoryHistory:{}}} as AnalysisResult;
 assert.deepEqual(matchingAnalysisResult({target:'inventory',daily:'2026-12-05',historyBasis:'current-v3'},old),{status:'error'});
});

test('one month shortcut clamps the calendar date and never emits duplicate option keys',()=>{
 for(const [today,expected] of [['2026-12-05','2026-11-05'],['2026-03-31','2026-02-28'],['2024-03-31','2024-02-29'],['2026-03-05','2026-02-05']]){
  const selection=inventoryComparisonSelection(initialAnalysisState(today),null,today);
  assert.equal(selection.options.find(option=>option.label.includes('1か月前'))?.key,expected);
  assert.equal(new Set(selection.options.map(option=>option.key)).size,selection.options.length);
 }
});
