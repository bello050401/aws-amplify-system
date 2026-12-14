import {analyzeHistory,validateHistory} from './turnover-stats.js';
import {runTurnoverSimulation} from './turnover-engine.js';
import {validateTurnoverPolicy} from './turnover-backtest.js';
import {analyzeMarkdown} from './turnover-markdown.js';

self.onmessage=({data:{records,settings,asOf,markdownEvidence,financialEvidence,manualKeys}})=>{
 try{
   const history=analyzeHistory(records,settings,{asOf});
   const verification=validateHistory(records,settings,{asOf});
   verification.policyBacktest=validateTurnoverPolicy(records,settings,asOf,financialEvidence,manualKeys);
   history.markdown=analyzeMarkdown(records,markdownEvidence,asOf);
   const simulation=runTurnoverSimulation(history,settings);
   // Stock is still observable when the assumptions required for a forecast are missing.
   if (simulation.status==='unavailable') {
     simulation.candidates=[...history.stock,...history.unresolvedStock].map(row=>({
       id:row.id,name:row.name,brand:row.brand,category:row.category||'未分類',
       quantity:row.quantity,cost:row.purchaseCost,currentPrice:row.currentPrice,
       cumulativeStorage:row.cumulativeStorage,ageMonths:row.ageMonths,saleAgeMonths:row.saleAgeMonths,
       candidate:false,overdue:false
     }));
   }
   // Only the reporting layers need to leave this worker.
   const summary={...history};
   delete summary.stock;
   delete summary.unresolvedStock;
   delete summary.productProfiles;
   self.postMessage({history:summary,verification,simulation});
 }catch(e){self.postMessage({error:e.message||'計算エラー'});}
};
