import {soldPurchaseCost} from './purchaseCost';
import { inventoryCategoryIds } from './categories';
import type { ValueSource } from './inventoryValue';

/** Current category membership, unrelated to the selected sales month.
 * Stored quantity times stored unit cost is a reference, not disposal-time cost. */
export interface DisposalSummary { count:number; registeredCost:number; unknownQuantityCount:number; unknownCostCount:number }
const nonnegativeInteger=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
export function buildDisposalSummary(rows:readonly ValueSource[],categories:readonly {id:string;name:string}[]):DisposalSummary|null {
  const ids=new Set(categories.filter(c=>['破棄','廃棄'].includes(c.name.normalize('NFKC').trim())).map(c=>c.id));
  const summary:DisposalSummary={count:0,registeredCost:0,unknownQuantityCount:0,unknownCostCount:0};
  for(const row of rows){
    if(row.deletedAt||!inventoryCategoryIds(row).some(id=>ids.has(id)))continue;
    summary.count++;
    const quantityKnown=nonnegativeInteger(row.quantity),costKnown=nonnegativeInteger(row.purchasePrice);
    if(!quantityKnown)summary.unknownQuantityCount++;
    if(!costKnown)summary.unknownCostCount++;
    if(quantityKnown&&costKnown)summary.registeredCost+=row.purchasePrice!*(soldPurchaseCost(row.customFields)?1:row.quantity!);
    // An unusable optional reference must not stop the existing sales publication.
    if(!Number.isSafeInteger(summary.registeredCost))return null;
  }
  return summary;
}
export function validDisposalSummary(value:unknown):value is DisposalSummary {
  if(!value||typeof value!=='object')return false;
  const s=value as DisposalSummary;
  return [s.count,s.registeredCost,s.unknownQuantityCount,s.unknownCostCount].every(nonnegativeInteger)&&s.unknownQuantityCount<=s.count&&s.unknownCostCount<=s.count;
}
/** Identical copy on Web and staff. Missing snapshots never masquerade as zero. */
export function disposalSummaryLabel(summary?:DisposalSummary|null):string {
  if(!summary)return '現在の破棄商品・登録数量分の原価：未集計';
  const unknown=[summary.unknownQuantityCount?`数量不明${summary.unknownQuantityCount.toLocaleString('ja-JP')}件`:'',summary.unknownCostCount?`単価不明${summary.unknownCostCount.toLocaleString('ja-JP')}件`:''].filter(Boolean);
  return `現在の破棄商品 ${summary.count.toLocaleString('ja-JP')}件｜登録数量分の原価 ${summary.registeredCost.toLocaleString('ja-JP')}円${unknown.length?`（${unknown.join('・')}）`:''}`;
}
