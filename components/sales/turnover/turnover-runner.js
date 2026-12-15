import {calculateTurnover} from './turnover-calculation.js';

self.onmessage=({data:{records,purchaseHistory,settings,asOf,markdownEvidence,financialEvidence,manualKeys,decisionInputs}})=>{
 try{
   self.postMessage(calculateTurnover({records,purchaseHistory,settings,asOf,markdownEvidence,financialEvidence,manualKeys,decisionInputs},{actualsOnly:true}));
 }catch(e){self.postMessage({error:e.message||'計算エラー'});}
};
