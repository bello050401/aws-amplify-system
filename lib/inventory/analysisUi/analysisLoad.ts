import {matchingAnalysisResult,type AnalysisPorts,type AnalysisRequest,type AnalysisResult} from './model';

/** A superseded or stalled read must never leave stale data or an endless spinner. */
export function startAnalysisLoad(load:AnalysisPorts['load'],request:AnalysisRequest,receive:(result:AnalysisResult)=>void,
  timeoutMs=20_000) {
  let active=true;
  const finish=(value:AnalysisResult)=>{
    if(!active)return;
    active=false;clearTimeout(timer);receive(matchingAnalysisResult(request,value));
  };
  const timer=setTimeout(()=>finish({status:'error'}),timeoutMs);
  void Promise.resolve().then(()=>load(request)).then(finish,()=>finish({status:'error'}));
  return ()=>{active=false;clearTimeout(timer);};
}
