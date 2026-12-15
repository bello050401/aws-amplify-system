import {buildTurnoverReport,type SavedTurnoverSettings} from '../../../lib/inventory/turnover/reportProjection';
import type {CompanyDataset} from '../../../lib/inventory/turnover/companyDataCore.mjs';
// Calculation code only: private records arrive via postMessage after authorization.
const scope=globalThis as unknown as {onmessage:(event:MessageEvent<{owner:string;actualsOnly?:boolean;data:CompanyDataset;saved:SavedTurnoverSettings}>)=>void;postMessage:(message:unknown)=>void};
scope.onmessage=async({data:input})=>{
  try {
    if(!input?.owner||!Array.isArray(input.data?.records)||input.data.records.length>30_000||!Number.isSafeInteger(input.saved?.revision)||!input.saved.overrides)throw Error('INVALID_INPUT');
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify({data:input.data,saved:input.saved})));
    const token=Array.from(new Uint8Array(bytes),value=>value.toString(16).padStart(2,'0')).join('');
    scope.postMessage({ok:true,report:buildTurnoverReport(input.data,input.saved,input.owner,token,undefined,{actualsOnly:input.actualsOnly===true})});
  } catch {scope.postMessage({ok:false});}
};
