import {calculateTurnover} from './turnover-calculation.js';

self.onmessage=({data:{records,settings,asOf,markdownEvidence,financialEvidence,manualKeys}})=>{
 try{
   self.postMessage(calculateTurnover({records,settings,asOf,markdownEvidence,financialEvidence,manualKeys}));
 }catch(e){self.postMessage({error:e.message||'計算エラー'});}
};
