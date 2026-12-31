import { inventoryCategoryIds, type CategoryRecord } from './categories';

/** Current 入金待ち membership across all dates, captured with the sales snapshot.
 * totalSales is the known registered salePrice subtotal. It is incomplete when
 * unknownPriceCount > 0; callers must not present it as the complete total. */
export interface PendingPaymentSummary { count:number; totalSales:number; unknownPriceCount:number }
export interface PendingPaymentSource extends CategoryRecord {
  salePrice?:number|null; deletedAt?:string|null; listingPartition?:string|null;
}
const nonnegativeInteger=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;

export function buildPendingPaymentSummary(rows:readonly PendingPaymentSource[],categories:readonly {id:string;name:string}[]):PendingPaymentSummary|null {
  const ids=new Set(categories.filter(c=>c.name.normalize('NFKC').trim()==='入金待ち').map(c=>c.id));
  // An absent workflow master is not proof that the current unpaid total is zero.
  if(!ids.size)return null;
  const summary:PendingPaymentSummary={count:0,totalSales:0,unknownPriceCount:0};
  for(const row of rows){
    if(row.deletedAt||row.listingPartition==='MERGED'||!inventoryCategoryIds(row).some(id=>ids.has(id)))continue;
    summary.count++;
    // Match the displayed registered sales amount: one salePrice per record,
    // regardless of quantity, sale date, purchase cost, fees or planned prices.
    if(nonnegativeInteger(row.salePrice))summary.totalSales+=row.salePrice;
    else summary.unknownPriceCount++;
    if(!Number.isSafeInteger(summary.totalSales))return null;
  }
  return summary;
}

export function validPendingPaymentSummary(value:unknown):value is PendingPaymentSummary {
  if(!value||typeof value!=='object')return false;
  const s=value as PendingPaymentSummary;
  return [s.count,s.totalSales,s.unknownPriceCount].every(nonnegativeInteger)&&s.unknownPriceCount<=s.count&&
    (s.count>s.unknownPriceCount||s.totalSales===0);
}

/** Current month only. An unknown subtotal must not be shown as zero. */
export function salesIncludingPending(sales:number, pending:unknown):number|null {
  if (!nonnegativeInteger(sales) || !validPendingPaymentSummary(pending)) return null;
  if (pending.count > 0 && pending.count === pending.unknownPriceCount) return null;
  const total = sales + pending.totalSales;
  return Number.isSafeInteger(total) ? total : null;
}
