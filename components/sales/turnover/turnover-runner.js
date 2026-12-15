import {calculateTurnover} from './turnover-calculation.js';

self.onmessage=({data:{records,purchaseHistory,settings,asOf,markdownEvidence,financialEvidence,manualKeys}})=>{
 try{
   self.postMessage(calculateTurnover({records,purchaseHistory,settings,asOf,markdownEvidence,financialEvidence,manualKeys},{actualsOnly:true}));
 }catch(e){self.postMessage({error:e.message||'計算エラー'});}
};
