import { inventorySku } from './analysis/skus';
import {soldPurchaseCost} from './purchaseCost';
import { inventoryCategoryIds } from './categories';
import { buildDisposalSummary, type DisposalSummary } from './disposalSummary';
import { buildPendingPaymentSummary, type PendingPaymentSummary } from './pendingPaymentSummary';

/** Purchase price is the stored unit acquisition cost (imported freight is already included). */
export const INVENTORY_VALUE_VERSION = 3;
export const VALUE_GROUPS = [
  { key: 'repair', label: '補修待ち', color: '#b78243' },
  { key: 'photo', label: '撮影待ち', color: '#7889ae' },
  { key: 'listing', label: '出品待ち', color: '#58a49b' },
  { key: 'selling', label: '販売中', color: '#264e47' },
  { key: 'hold', label: '保留', color: '#c58c86' },
  { key: 'coordination', label: 'リース/コーディネート', color: '#678eb0' },
  { key: 'wholesale', label: '業者間', color: '#9b8ba5' },
  { key: 'other', label: 'その他', color: '#929b94' },
] as const;
export interface ValueSource {
  id: string; sku?: string | null; name?: string | null;
  quantity?: number | null; purchasePrice?: number | null; customFields?:unknown;
  salePrice?: number | null; listingPartition?: string | null;
  categoryIds?: readonly (string | null)[] | null; categoryId?: string | null;
  saleEndDate?: string | null; deletedAt?: string | null;
}
export interface ValueIssue { id: string; sku: string; name: string; reason: string }
export interface SkuCounts { skuCount?: number; unknownSkuRecords?: number }
export interface ValueGroup extends SkuCounts { key: string; label: string; color: string; amount: number; quantity: number; count: number }
export interface InventoryValue extends SkuCounts {
  pendingPaymentSummary?: PendingPaymentSummary | null;
  disposalSummary?: DisposalSummary | null;
  excludesOfficeEquipment?: true;
  version: 2 | 3; asOf: string; total: number; quantity: number; count: number;
  groups: ValueGroup[]; other: { label: string; amount: number; quantity: number; count: number }[];
  issues: ValueIssue[]; issueCount: number; excluded: { label: string; amount: number; count: number }[];
  unpricedCount: number;
  month?: string; source?: string;
}
export type InventoryValueView = { status: 'ok'; value: InventoryValue } | { status: 'missing' | 'error' };

// Exact workflow labels used by existing inventory/sales workflows. No substring matching.
const excludedCategories = new Set(['破棄','廃棄','発送完了','発送済み','売り切れ','入金待ち','未入金','売り切れ 未入金','出荷指示済','出荷指示済み','無償提供','事務所備品']);
const groupAliases:Record<string,string>={
  '補修待ち':'repair','保留':'hold','コーディネート用':'coordination','リース/コーディネート':'coordination','撮影待ち':'photo','出品待ち':'listing','五十嵐さん':'listing',
  '販売中':'selling','出品中':'selling','複数在庫 未出品':'selling','複数在庫未出品':'selling','業者間':'wholesale',
};
const keyForLabel=(name:string)=>groupAliases[name];
const groupPriority=['wholesale','coordination','hold','repair','photo','listing','selling'];

/** The only workflow eligibility/cost selector; analysis must use this exact contract. */
export function selectInventoryValueRow(row: ValueSource, masters: ReadonlyMap<string,string>) {
  const labels = inventoryCategoryIds(row).map(id=>masters.get(id)??'不明なカテゴリ');
  const mappedKeys=[...new Set(labels.map(keyForLabel).filter(Boolean))];
  const quantity=row.quantity??0;
  const validQuantity=Number.isSafeInteger(quantity)&&quantity>=0;
  // Special purpose labels take precedence; each inventory record contributes once.
  // Unassigned multiple-stock merchandise belongs to selling; office supplies are excluded from inventory.
  const fallback=validQuantity&&quantity>=2&&!labels.includes('事務所備品')?'selling':'other';
  const groupKey=groupPriority.find(key=>mappedKeys.includes(key))??fallback;
  const excludedLabel = labels.find(label=>excludedCategories.has(label));
  const validPrice=Number.isSafeInteger(row.purchasePrice)&&row.purchasePrice!>=0;
  const amount=validPrice&&validQuantity?row.purchasePrice!*(soldPurchaseCost(row.customFields)?1:quantity):0;
  if(!Number.isSafeInteger(amount))throw new Error('在庫金額が計算上限を超えています');
  return {labels,mappedKeys,groupKey,excludedLabel,quantity,validQuantity,validPrice,amount,
    eligible:!row.deletedAt&&!excludedLabel&&validQuantity&&quantity>0};
}

export function buildInventoryValue(rows: readonly ValueSource[], categories: readonly {id:string;name:string}[], asOf: string): InventoryValue {
  const masters = new Map(categories.map(c => [c.id,c.name]));
  const groups: ValueGroup[] = VALUE_GROUPS.map(g => ({...g, amount:0,quantity:0,count:0,skuCount:0,unknownSkuRecords:0}));
  const skus = new Set<string>();
  const groupSkus = new Map(groups.map(group=>[group.key,new Set<string>()]));
  let unknownSkuRecords = 0;
  const excluded = new Map<string,{label:string;amount:number;count:number}>();
  const issues: ValueIssue[] = [];
  const seen = new Set<string>(); let unpricedCount = 0, issueCount = 0;
  // Keep the read model bounded even when source data is incomplete on a large import.
  const issue = (r:ValueSource,reason:string) => {issueCount++;if(issues.length<50) issues.push({id:r.id,sku:r.sku??'',name:(r.name??'').slice(0,300),reason});};
  for (const row of rows) {
    if (seen.has(row.id)) throw new Error('在庫IDが重複しています');
    seen.add(row.id);
    if (row.deletedAt) continue;
    const {mappedKeys,groupKey,excludedLabel,quantity,validPrice,amount} = selectInventoryValueRow(row,masters);
    if (excludedLabel) {
      const entry = excluded.get(excludedLabel)??{label:excludedLabel,amount:0,count:0};
      entry.amount+=amount; entry.count++; excluded.set(excludedLabel,entry);
      if (quantity>0 && row.saleEndDate && mappedKeys.length) issue(row,'作業カテゴリと販売終了日が併存しています。集計対象外です。');
      continue;
    }
    if (!Number.isSafeInteger(quantity)||quantity<0) {issue(row,'数量が不正のため集計できません');continue;}
    if (quantity===0) continue;
    const group = groups.find(g=>g.key===groupKey)!;
    if (mappedKeys.length>1&&groupKey!=='wholesale') issue(row,`作業カテゴリが複数あります。「${group.label}」に一度だけ計上しています。`);
    if (!validPrice) {unpricedCount++;issue(row,'購入単価が未入力または不正です。数量のみ計上しています。');}
    const sku=inventorySku(row.sku);
    if(sku===null){unknownSkuRecords++;group.unknownSkuRecords!++;}
    else {skus.add(sku);groupSkus.get(group.key)!.add(sku);}
    group.amount+=amount; group.quantity+=quantity; group.count++;
  }
  for(const group of groups) group.skuCount=groupSkus.get(group.key)!.size;
  const total=groups.reduce((s,g)=>s+g.amount,0);
  if (!Number.isSafeInteger(total)) throw new Error('在庫金額が計算上限を超えています');
  return {skuCount:skus.size,unknownSkuRecords,version:INVENTORY_VALUE_VERSION,excludesOfficeEquipment:true,asOf,total,quantity:groups.reduce((s,g)=>s+g.quantity,0),count:groups.reduce((s,g)=>s+g.count,0),groups,other:[],issues,issueCount,excluded:[...excluded.values()],unpricedCount,disposalSummary:buildDisposalSummary(rows,categories),pendingPaymentSummary:buildPendingPaymentSummary(rows,categories)};
}

/** Fail closed for malformed or old snapshots; never turn a failed calculation into ¥0. */
export function parseInventoryValue(json: string, allowLegacy = false): InventoryValue {
  const v=JSON.parse(json) as InventoryValue;
  const integer=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
  const validSkuCounts=(item:SkuCounts)=> (item.skuCount===undefined||integer(item.skuCount))&&(item.unknownSkuRecords===undefined||integer(item.unknownSkuRecords));
  const definitions = allowLegacy && v?.version===2 ? VALUE_GROUPS.filter(g=>!['hold','coordination','other'].includes(g.key)) : VALUE_GROUPS;
  if(!validSkuCounts(v)||(v.version!==INVENTORY_VALUE_VERSION&&!(allowLegacy&&v.version===2))||!Number.isFinite(Date.parse(v.asOf))||!integer(v.total)||!integer(v.quantity)||!integer(v.count)||!integer(v.unpricedCount)||!integer(v.issueCount)||
    !Array.isArray(v.groups)||v.groups.length!==definitions.length||v.groups.some((g,i)=>g.key!==definitions[i].key||!validSkuCounts(g)||!integer(g.amount)||!integer(g.quantity)||!integer(g.count))||
    v.groups.reduce((s,g)=>s+g.amount,0)!==v.total||v.groups.reduce((s,g)=>s+g.quantity,0)!==v.quantity||v.groups.reduce((s,g)=>s+g.count,0)!==v.count||
    !Array.isArray(v.issues)||!Array.isArray(v.other)||!Array.isArray(v.excluded)) throw new Error('在庫集計を確認できません');
  return {...v,groups:v.groups.map((g,i)=>({...g,label:definitions[i].label,color:definitions[i].color}))};
}

export function donutSegments(groups: readonly ValueGroup[],metric:'amount'|'quantity'='amount') {
  const total=groups.reduce((s,g)=>s+g[metric],0);let offset=0;
  return groups.filter(g=>g[metric]>0).map(g=>{const length=total>0?g[metric]/total*100:0;const segment={...g,length,offset};offset+=length;return segment;});
}
