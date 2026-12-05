import {inventoryComparisonRequest,type AnalysisResult,type AnalysisState,type AnalysisRequest} from './model';

/** Only captured days of the same inventory basis may become automatic selections. */
export function inventoryComparisonSelection(state:AnalysisState,anchor:AnalysisResult|null,today:string) {
  const capture=anchor?.status==='ok'?anchor:null;
  const available=(capture?.metadata.inventoryHistoryAvailableDays??[]).filter(day=>day<capture!.metadata.coverageEnd).sort().reverse();
  const verified=capture?.metadata.inventoryHistoryComparableDays;
  const originalDays=(capture?.metadata.inventoryHistoryOriginalDays??available).filter(day=>day<capture!.metadata.coverageEnd).sort().reverse();
  const days=(verified??available).filter(day=>day<capture!.metadata.coverageEnd).sort().reverse();
  const latest=!state.inventoryCompareOriginal&&!state.inventoryCompareDay&&!state.inventoryCompareWeeks&&state.inventoryCompareLatest!==false;
  const day=state.inventoryCompareDay || (state.inventoryCompareWeeks
    ? inventoryComparisonRequest(capture?.metadata.asOf??today+'T00:00:00+09:00',state.inventoryCompareWeeks).daily!
    : latest?days[0]:undefined);
  const reconstructed=!state.inventoryCompareOriginal&&Boolean(day&&capture?.metadata.inventoryHistoryV3ArchiveDays?.includes(day)&&!capture?.metadata.inventoryHistoryOriginalComparableDays?.includes(day));
  const request:AnalysisRequest|null=day?{target:'inventory',daily:day,...(reconstructed?{historyBasis:'current-v3' as const}:{})}:null;
  const options:{key:string;label:string;disabled?:boolean}[]=[{key:'0',label:'現在のみ'},{key:'latest',label:'直近の記録',disabled:!days.length}];
  const anchorDay=capture?.metadata.coverageEnd??today;
  for(const offset of [1,3,7,14,21,28]){
    const target=new Date(Date.parse(anchorDay)-offset*86400000).toISOString().slice(0,10);
    options.push({key:target,label:offset<14?offset+'日前':offset/7+'週間前',disabled:verified!==undefined&&!days.includes(target)});
  }
  const [year,month,date]=anchorDay.split('-').map(Number),priorMonthEnd=new Date(Date.UTC(year,month-1,0));
  const monthAgo=new Date(Date.UTC(year,month-2,Math.min(date,priorMonthEnd.getUTCDate()))).toISOString().slice(0,10);
  const matchingMonth=options.find(option=>option.key===monthAgo);
  if(matchingMonth)matchingMonth.label+=' / 1か月前';
  else options.push({key:monthAgo,label:'1か月前',disabled:verified!==undefined&&!days.includes(monthAgo)});
  return {days,originalDays,request,day,latest,reconstructed,options,selected:state.inventoryCompareOriginal?'original':latest?'latest':day??'0',excluded:verified===undefined?0:available.filter(day=>!days.includes(day)).length,
    label:state.inventoryCompareOriginal?'当時基準の保存記録':latest?'直近の記録':state.inventoryCompareDay?'指定日':state.inventoryCompareWeeks+'週間前'};
}

export function selectInventoryComparison(value:string):Partial<AnalysisState> {
  return {inventoryCompareWeeks:0,inventoryCompareDay:value==='0'||value==='latest'?'':value,inventoryCompareLatest:value==='latest',inventoryCompareOriginal:false};
}
