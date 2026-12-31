import type {AnalysisRequest,AnalysisResult} from '../analysis/types';
import {monthPeriod} from '../analysis/period';
export function dailyPurchaseRequest(month:string):AnalysisRequest {
  const period=monthPeriod(month,month+'-01T00:00:00.000Z');
  return {target:'acquisitions',start:period.start,end:period.end};
}
export function dailyPurchaseResult(month:string,result:AnalysisResult) {
  const request=dailyPurchaseRequest(month);
  if (result.status!=='ok') return result;
  if(result.target!=='acquisitions'||result.period?.start!==request.start||result.period?.end!==request.end) return {status:'error' as const};
  if(!result.acquisitionDaily || result.metadata.acquisitionDailyVersion!==2 || !result.acquisitionDaily.total) return {status:'missing' as const};
  return result;
}
export const purchaseYen=(value:number)=>'¥'+value.toLocaleString('ja-JP');

type CostLine={amount:number;unknownAmount:number;records:number;combinedAmount?:number;provisionalAmount?:number;provisionalCount?:number};
export function purchaseDisplay(line:CostLine) {
  const count=line.provisionalCount??0, missing=line.unknownAmount-count;
  const total=missing>0&&missing===line.records?'未確定':purchaseYen(line.combinedAmount??line.amount);
  const estimate=count?'うち未照合 '+purchaseYen(line.provisionalAmount??0)+'（'+count+'件）':'';
  const held=missing?'金額保留 '+missing+'件（合計外）':'';
  const label=(count?'（暫定含む）':'')+(missing?'（確認できた分）':'');
  return {total,estimate,held,label,confirmed:line.records===line.unknownAmount?'—':purchaseYen(line.amount)};
}
