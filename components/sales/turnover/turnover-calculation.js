import {analyzeHistory,validateHistory,DEFAULT_SETTINGS} from './turnover-stats.js';
import {runTurnoverSimulation,SIMULATION_DEFAULTS} from './turnover-engine.js';
import {validateTurnoverPolicy} from './turnover-backtest.js';
import {analyzeMarkdown} from './turnover-markdown.js';
import {analyzeStoppingDecisions} from './turnover-stopping.js';

/** One merge order for the web worker and the server report. */
export function turnoverSettings(evidence,overrides={}) {
  const defaults={...DEFAULT_SETTINGS,...SIMULATION_DEFAULTS,...evidence?.values};
  return {...defaults,...overrides,categories:{...defaults.categories,...overrides.categories}};
}

/** Runtime checkpoints bound server work without changing the web calculation. */
export function calculateTurnover({records,purchaseHistory,settings,asOf,markdownEvidence,financialEvidence,manualKeys,decisionInputs},runtime={}) {
  const checkpoint=runtime.checkpoint||(()=>{});
  checkpoint();
  const history=analyzeHistory(records,settings,{asOf,purchaseHistory});
  const stopping=analyzeStoppingDecisions(history,settings,decisionInputs);
  checkpoint();
  if(runtime.actualsOnly) {
    const simulation={status:'unavailable',actualsOnly:true,notes:['全社の共通販売枠・資金を使う一律期限の最適化は実行していません。実績と、別枠の商品別・条件付き回収比較を表示します。'],
      missingCosts:[],excluded:0,candidates:history.currentStock.map(row=>({...row,cost:row.purchaseCost,
        candidate:false,overdue:false,comparisons:[]}))};
    const verification={cutoff:null,end:asOf,holdoutMonths:0,testUnits:0,trainingUnits:0,eligibleUnits:0,skippedUnits:0,unknownOutcomeUnits:0,
      predictedRetailUnits:null,actualRetailUnits:null,brierScore:null,reason:'実績表示では将来予測の検証を実行しません。',monetary:{},
      actualsOnly:true,policyBacktest:{status:'unavailable',reason:'実績表示では販売期限の検証を実行しません。',notes:[]}};
    const summary={...history};delete summary.stock;delete summary.unresolvedStock;delete summary.productProfiles;
    checkpoint();return {history:summary,verification,simulation,stopping};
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
  return {history:summary,verification,simulation,stopping};
}
