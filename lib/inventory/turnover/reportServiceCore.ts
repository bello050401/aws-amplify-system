import type {CompanyDataset} from './companyDataCore.mjs';
import type {TurnoverReport} from './reportTypes';
import {buildTurnoverReport,turnoverSnapshotToken,turnoverReportPage,type SavedTurnoverSettings} from './report';

export class TurnoverReportUnavailable extends Error {}
export interface TurnoverReportPorts {
  loadData:()=>Promise<CompanyDataset>; loadSettings:()=>Promise<SavedTurnoverSettings>;
  build?:typeof buildTurnoverReport; now?:()=>number; timeoutMs?:number;
}
/** Bounded owner-scoped report cache. Only compact DTOs, never history/product profiles, are retained here. */
export function createTurnoverReportService(ports:TurnoverReportPorts) {
  const cache=new Map<string,{token:string;report:TurnoverReport;until:number}>();
  const flights=new Map<string,Promise<TurnoverReport>>();
  const now=ports.now||Date.now,timeout=ports.timeoutMs??24_000;
  const maxEntries=4,maxBytes=4*1024*1024;
  return async function report(owner:string,offset=0,limit=1000,actualsOnly=false):Promise<TurnoverReport> {
    if(!owner)throw new TurnoverReportUnavailable('OWNER_REQUIRED');
    if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>1000)throw new TurnoverReportUnavailable('INVALID_PAGE');
    const deadline=now()+timeout;
    const checkpoint=()=>{if(now()>=deadline)throw new TurnoverReportUnavailable('REPORT_TIMEOUT');};
    let timer:ReturnType<typeof setTimeout>|undefined;
    const work=(async()=>{
      // Read settings consistently even on a cache hit: a saved web change invalidates mobile immediately.
      const [data,saved]=await Promise.all([ports.loadData(),ports.loadSettings()]);
      checkpoint();
      if(data.records.length>30_000)throw new TurnoverReportUnavailable('REPORT_TOO_LARGE');
      const token=turnoverSnapshotToken(data,saved),key=JSON.stringify([owner,actualsOnly,token]);
      const scope=JSON.stringify([owner,actualsOnly]);
      const cached=cache.get(scope);
      if(cached&&cached.token===token&&cached.until>now()){
        cache.delete(scope);cache.set(scope,cached);return cached.report;
      }
      const flight=flights.get(key);
      if(flight)return flight;
      if(flights.size>=2)throw new TurnoverReportUnavailable('REPORT_BUSY');
      // Yield once to register the in-flight promise before entering the synchronous shared engine.
      const task=Promise.resolve().then(()=>{
        checkpoint();
        const result=(ports.build||buildTurnoverReport)(data,saved,owner,token,checkpoint,{actualsOnly});
        checkpoint();
        if(Buffer.byteLength(JSON.stringify(result),'utf8')>maxBytes)throw new TurnoverReportUnavailable('REPORT_TOO_LARGE');
        cache.delete(scope);cache.set(scope,{token,report:result,until:now()+10*60_000});
        while(cache.size>maxEntries)cache.delete(cache.keys().next().value!);
        return result;
      }).finally(()=>{flights.delete(key);});
      flights.set(key,task);
      return task;
    })();
    try {
      const value=await Promise.race([work,new Promise<never>((_,reject)=>{
        timer=setTimeout(()=>reject(new TurnoverReportUnavailable('REPORT_TIMEOUT')),timeout);
      })]);
      if(offset>value.simulation.stockTotal)throw new TurnoverReportUnavailable('INVALID_PAGE');
      return turnoverReportPage(value,offset,limit);
    } finally {if(timer)clearTimeout(timer);}
  };
}
