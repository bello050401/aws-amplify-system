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
