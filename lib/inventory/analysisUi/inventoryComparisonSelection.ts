import {inventoryComparisonRequest,type AnalysisResult,type AnalysisState,type AnalysisRequest} from './model';

/** Only captured days of the same inventory basis may become automatic selections. */
export function inventoryComparisonSelection(state:AnalysisState,anchor:AnalysisResult|null,today:string) {
  const capture=anchor?.status==='ok'?anchor:null;
  const available=(capture?.metadata.inventoryHistoryAvailableDays??[]).filter(day=>day<capture!.metadata.coverageEnd).sort().reverse();
  const verified=capture?.metadata.inventoryHistoryComparableDays;
  const days=(verified??available).filter(day=>day<capture!.metadata.coverageEnd).sort().reverse();
  const latest=!state.inventoryCompareDay&&!state.inventoryCompareWeeks&&state.inventoryCompareLatest!==false;
  const day=state.inventoryCompareDay || (state.inventoryCompareWeeks
    ? inventoryComparisonRequest(capture?.metadata.asOf??today+'T00:00:00+09:00',state.inventoryCompareWeeks).daily!
    : latest?days[0]:undefined);
  const request:AnalysisRequest|null=day?{target:'inventory',daily:day}:null;
  const options:{key:string;label:string;disabled?:boolean}[]=[{key:'0',label:'現在のみ'},{key:'latest',label:'直近の記録',disabled:!days.length}];
  const anchorDay=capture?.metadata.coverageEnd??today;
  for(const offset of [1,3,7,14,21,28]){
    const target=new Date(Date.parse(anchorDay)-offset*86400000).toISOString().slice(0,10);
    options.push({key:target,label:offset<14?offset+'日前':offset/7+'週間前',disabled:verified!==undefined&&!days.includes(target)});
  }
  return {days,request,day,latest,options,selected:latest?'latest':day??'0',excluded:verified===undefined?0:available.filter(day=>!days.includes(day)).length,
    label:latest?'直近の記録':state.inventoryCompareDay?'指定日':state.inventoryCompareWeeks+'週間前'};
}

export function selectInventoryComparison(value:string):Partial<AnalysisState> {
  return {inventoryCompareWeeks:0,inventoryCompareDay:value==='0'||value==='latest'?'':value,inventoryCompareLatest:value==='latest'};
}
