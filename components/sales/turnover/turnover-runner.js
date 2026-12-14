import {analyzeHistory,validateHistory} from './turnover-stats.js';
import {runTurnoverSimulation} from './turnover-engine.js';

self.onmessage=({data:{records,settings,asOf}})=>{
 try{
   const history=analyzeHistory(records,settings,{asOf});
   const verification=validateHistory(records,settings,{asOf});
   const simulation=runTurnoverSimulation(history,settings);
   // Stock is still observable when the assumptions required for a forecast are missing.
   if (simulation.status==='unavailable') {
     simulation.candidates=[...history.stock,...history.unresolvedStock].map(row=>({
       id:row.id,name:row.name,brand:row.brand,category:row.category||'未分類',
       quantity:row.quantity,cost:row.purchaseCost,currentPrice:row.currentPrice,
       cumulativeStorage:row.cumulativeStorage,ageMonths:row.ageMonths,candidate:false,overdue:false
     }));
   }
   // Only the reporting layers need to leave this worker.
   const {groups,bands,salePriceBands,coverage,missing,excluded,bandBasis,throughput,channels}=history;
   self.postMessage({history:{asOf,groups,bands,salePriceBands,coverage,missing,excluded,bandBasis,throughput,channels},verification,simulation});
 }catch(e){self.postMessage({error:e.message||'計算エラー'});}
};
