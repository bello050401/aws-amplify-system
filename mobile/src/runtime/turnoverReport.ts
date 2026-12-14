import type {TurnoverReport} from '../../../lib/inventory/turnover/reportTypes';

function denied() {
  const error=new Error('売上分析を閲覧できる管理者でログインしてください。');
  error.name='TurnoverAccessError';
  return error;
}

/** A failed authentication refresh cannot leave a previously authorized report visible. */
export async function turnoverSession<T>(authenticate:()=>Promise<T>):Promise<T> {
  try {return await authenticate();}
  catch {throw denied();}
}

/** Never join pages belonging to different owners, settings revisions or inventory snapshots. */
export async function fetchTurnoverReport(owner:string,read:(offset:number,snapshotToken?:string)=>Promise<Response>):Promise<TurnoverReport> {
  let combined:TurnoverReport|undefined;
  const ids=new Set<string>();
  for(let offset=0;;){
    const response=await read(offset,combined?.snapshot.token);
    if(response.status===401||response.status===403)throw denied();
    if(!response.ok)throw Error('売上分析を取得できませんでした。');
    const page=await response.json() as TurnoverReport;
    if(page?.owner!==owner)throw denied();
    if(page.schemaVersion!==1||!page.snapshot||typeof page.snapshot.token!=='string'||!page.snapshot.token||!page.settings||!page.verification||
      !Array.isArray(page.history?.monthlySaleDurations)||!Array.isArray(page.history.groups)||
      !Array.isArray(page.simulation?.scenarios)||!Array.isArray(page.simulation.candidates))throw Error('分析データの形式を確認できませんでした。');
    const {candidates,stockTotal,stockOffset}=page.simulation;
    if(!Number.isSafeInteger(stockTotal)||stockOffset!==offset||stockTotal<offset+candidates.length||
      (candidates.length===0&&offset<stockTotal))throw Error('在庫の読み込み位置を確認できませんでした。');
    for(const item of candidates){
      if(typeof item?.id!=='string'||!item.id||ids.has(item.id))throw Error('在庫情報が更新されました。再読み込みしてください。');
      ids.add(item.id);
    }
    if(!combined)combined=page;
    else {
      if(page.asOf!==combined.asOf||page.snapshot.token!==combined.snapshot.token||
        page.snapshot.settingsRevision!==combined.snapshot.settingsRevision||stockTotal!==combined.simulation.stockTotal)
        throw Error('集計中にデータが更新されました。再読み込みしてください。');
      combined.simulation.candidates.push(...candidates);
    }
    offset+=candidates.length;
    if(offset===stockTotal)return combined;
  }
}
