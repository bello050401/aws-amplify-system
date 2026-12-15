import {analyzeHistory,validateHistory,DEFAULT_SETTINGS} from './turnover-stats.js';
import {runTurnoverSimulation,SIMULATION_DEFAULTS} from './turnover-engine.js';
import {validateTurnoverPolicy} from './turnover-backtest.js';
import {analyzeMarkdown} from './turnover-markdown.js';

/** One merge order for the web worker and the server report. */
export function turnoverSettings(evidence,overrides={}) {
  const defaults={...DEFAULT_SETTINGS,...SIMULATION_DEFAULTS,...evidence?.values};
  return {...defaults,...overrides,categories:{...defaults.categories,...overrides.categories}};
}

/** Runtime checkpoints bound server work without changing the web calculation. */
export function calculateTurnover({records,purchaseHistory,settings,asOf,markdownEvidence,financialEvidence,manualKeys},runtime={}) {
  const checkpoint=runtime.checkpoint||(()=>{});
  checkpoint();
  const history=analyzeHistory(records,settings,{asOf,purchaseHistory});
  checkpoint();
  if(runtime.actualsOnly) {
    const simulation={status:'unavailable',actualsOnly:true,notes:['登録された実績だけを表示しています。将来予測・販売期限の最適化は実行していません。'],
      missingCosts:[],excluded:0,candidates:history.currentStock.map(row=>({...row,cost:row.purchaseCost,
        candidate:false,overdue:false,comparisons:[]}))};
    const verification={cutoff:null,end:asOf,holdoutMonths:0,testUnits:0,trainingUnits:0,eligibleUnits:0,skippedUnits:0,unknownOutcomeUnits:0,
      predictedRetailUnits:null,actualRetailUnits:null,brierScore:null,reason:'実績表示では将来予測の検証を実行しません。',monetary:{},
      actualsOnly:true,policyBacktest:{status:'unavailable',reason:'実績表示では販売期限の検証を実行しません。',notes:[]}};
    const summary={...history};delete summary.stock;delete summary.unresolvedStock;delete summary.productProfiles;
    checkpoint();return {history:summary,verification,simulation};
  }
  const verification=validateHistory(records,settings,{asOf});
  checkpoint();
  verification.policyBacktest=validateTurnoverPolicy(records,settings,asOf,financialEvidence,manualKeys,checkpoint);
  checkpoint();
  history.markdown=analyzeMarkdown(records,markdownEvidence,asOf);
  const simulation=runTurnoverSimulation(history,settings,{checkpoint});
  if (simulation.status==='unavailable') {
    simulation.candidates=[...history.stock,...history.unresolvedStock].map(row=>({
      id:row.id,name:row.name,brand:row.brand,category:row.category||'未分類',
      quantity:row.quantity,cost:row.purchaseCost,currentPrice:row.currentPrice,
      cumulativeStorage:row.cumulativeStorage,ageMonths:row.ageMonths,saleAgeMonths:row.saleAgeMonths,
      candidate:false,overdue:false,comparisons:[]
    }));
  }
  const summary={...history};
  delete summary.stock;
  delete summary.unresolvedStock;
  delete summary.productProfiles;
  checkpoint();
  return {history:summary,verification,simulation};
}
