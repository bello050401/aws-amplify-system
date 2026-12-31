import {recordedDay} from './analysis/period';
import {selectInventoryValueRow,type ValueSource} from './inventoryValue';
export type StockHistory=Record<string,{total:number;selling?:number}>;
type Row=ValueSource & {transactionDate?:string|null;saleStartDate?:string|null};

// Use the sold slice's recorded total cost once, plus any separate remaining stock.
// Do not extrapolate a past sales status from today's category or purchase quantity.
export function estimateStockHistory(rows:readonly Row[],masters:ReadonlyMap<string,string>,today:string):StockHistory{
  const result:StockHistory={};
  const end=today.slice(0,7);
  for(const row of rows){
    if(row.deletedAt||row.listingPartition==='MERGED')continue;
    const v=selectInventoryValueRow(row,masters);
    if(!v.validPrice||v.labels.includes('事務所備品'))continue;
    const sold=recordedDay(row.saleEndDate);
    if(!sold&&(!v.eligible||row.saleEndDate))continue;
    const listed=recordedDay(row.saleStartDate);
    const start=recordedDay(row.transactionDate)??listed;
    if(!start||start>today)continue;
    const amount=sold?row.purchasePrice!:v.amount;
    const stop=sold?sold.slice(0,7):end;
    for(let key=start<'2023-01'?'2023-01':start.slice(0,7);key<stop&&key<end;){
      const bucket=result[key]??={total:0};
      bucket.total+=amount;
      if(listed&&listed.slice(0,7)<=key)bucket.selling=(bucket.selling??0)+amount;
      const m=Number(key.slice(5));
      key=m===12?(Number(key.slice(0,4))+1)+'-01':key.slice(0,5)+String(m+1).padStart(2,'0');
    }
  }
  return result;
}
