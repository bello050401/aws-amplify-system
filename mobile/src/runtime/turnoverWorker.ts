import type {TurnoverReport} from '../../../lib/inventory/turnover/reportTypes';

interface BrowserReportOptions {
  origin:string;
  signal?:AbortSignal;
  read:(path:string,signal:AbortSignal)=>Promise<Response>;
  createWorker?:(url:string)=>Worker;
  timeoutMs?:number;
}

function unauthorized() {
  const error=new Error('管理者のログイン状態を確認してください。');
  error.name='TurnoverAccessError';
  return error;
}

/** Compute on the phone so a full ledger does not depend on a single server request's CPU deadline. */
export async function fetchBrowserTurnoverReport(owner:string,options:BrowserReportOptions):Promise<TurnoverReport> {
  const {signal,read}=options;
  const controller=new AbortController();
  const stop=()=>controller.abort();
  const aborted=()=>new Error('分析の読み込みを中断しました。');
  let worker:Worker|undefined;
  let cancelComputation:(()=>void)|undefined;
  const timer=setTimeout(stop,options.timeoutMs??180_000);
  signal?.addEventListener('abort',stop,{once:true});
  try {
    if(!owner)throw unauthorized();
    if(signal?.aborted)stop();
    async function get(path:string) {
      if(controller.signal.aborted)throw aborted();
      const response=await read(path,controller.signal);
      if(response.status===401||response.status===403)throw unauthorized();
      if(!response.ok)throw Error('分析元のデータを取得できませんでした。');
      return response.json();
    }
    async function verifyAccess() {
      const session=await get('/api/mobile/session');
      if(session?.owner!==owner||session.role!=='ADMIN'||session.features?.sales!==true)throw unauthorized();
    }
    await verifyAccess();
    const [data,saved]=await Promise.all([get('/api/inventory/turnover/data'),get('/api/inventory/turnover/settings')]);
    await verifyAccess();
    if(controller.signal.aborted)throw aborted();
    const url=new URL('/staff-app/turnover-report-worker.js',options.origin).href;
    worker=options.createWorker?options.createWorker(url):new Worker(url);
    const activeWorker=worker;
    const result=await new Promise<TurnoverReport>((resolve,reject)=>{
      cancelComputation=()=>reject(aborted());
      controller.signal.addEventListener('abort',cancelComputation,{once:true});
      activeWorker.onerror=()=>reject(Error('分析の計算に失敗しました。'));
      activeWorker.onmessageerror=()=>reject(Error('分析結果を読み取れませんでした。'));
      activeWorker.onmessage=({data:message})=>{
        const report=message?.report as TurnoverReport|undefined;
        if(!message?.ok||!report||report.schemaVersion!==1||report.owner!==owner||
          !Array.isArray(report.history?.monthlySaleDurations)||!Array.isArray(report.simulation?.candidates)||
          report.simulation.stockTotal!==report.simulation.candidates.length){
          reject(Error('分析結果の確認に失敗しました。'));return;
        }
        resolve(report);
      };
      activeWorker.postMessage({owner,data,saved,actualsOnly:true});
    });
    return result;
  } finally {
    if(cancelComputation)controller.signal.removeEventListener('abort',cancelComputation);
    worker?.terminate();
    clearTimeout(timer);
    signal?.removeEventListener('abort',stop);
    controller.abort();
  }
}
