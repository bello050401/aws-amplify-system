/** UI-only input rules. Channel prices are always planned by the shared domain model. */
export function parseMarkdownPrice(value: string): number | null {
  if (!/^[1-9]\d*$/.test(value)) return null;
  const price = Number(value);
  return Number.isSafeInteger(price) ? price : null;
}

export function discountedYahooPrice(current: number | null, input: string, mode: "yen" | "percent"): number | null {
  if (current === null || !Number.isSafeInteger(current) || current <= 0) return null;
  let result: number;
  if (mode === "yen") {
    const amount = parseMarkdownPrice(input);
    if (amount === null) return null;
    result = current - amount;
  } else {
    if (!/^(?:\d{1,2})(?:\.\d{1,2})?$/.test(input)) return null;
    // Integer basis points avoid floating point errors at exact yen boundaries.
    const [whole, fraction = ""] = input.split(".");
    const basisPoints = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
    if (basisPoints <= 0 || basisPoints >= 10000) return null;
    result = Math.floor(current * (10000 - basisPoints) / 10000);
  }
  return Number.isSafeInteger(result) && result > 0 && result < current ? result : null;
}

export function toggleMarkdownSelection(selected: ReadonlySet<string>, id: string, limit = 50): Set<string> {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id);
  else if (next.size < limit) next.add(id);
  return next;
}

/** Read only the explicit selection, serially; a rate-limit response ends this batch. */
export async function readSelectedMarkdownPublicPrices<T,R extends {stopBatch?:boolean}>(rows:readonly T[],read:(row:T)=>Promise<R>,onResult:(row:T,result:R)=>void,wait:()=>Promise<void>=()=>new Promise(resolve=>setTimeout(resolve,1000))):Promise<R|undefined>{
 for(const [index,row] of rows.entries()){if(index)await wait();const result=await read(row);onResult(row,result);if(result.stopBatch)return result;}
}

/** Status evidence must be newer than this explicit request, and the inventory version unchanged. */
export function selectedMarkdownPriceProgress(rows:readonly {id:string;updatedAt:string|null;eligible:boolean;reason?:string;source?:{priceReadCheckedAt?:string|null;priceReadError?:string}}[],items:readonly {id:string;updatedAt:string|null;requestedAt?:string}[],requestedAt:string){
 const selected=items.map(item=>rows.find(row=>row.id===item.id));
 if(selected.some((row,index)=>!row||row.updatedAt!==items[index].updatedAt))return {status:'changed' as const,checked:0,total:items.length,message:'確認中に商品が変更されました。①の連携情報更新からやり直してください。'};
 const checked=selected.filter((row,index)=>Date.parse(row?.source?.priceReadCheckedAt??'')>=Date.parse(items[index].requestedAt??requestedAt)).length;
 if(checked<items.length)return {status:'waiting' as const,checked,total:items.length};
 const failed=selected.filter(row=>!row!.eligible);
 return failed.length?{status:'attention' as const,checked,total:items.length,message:failed.map(row=>row!.source?.priceReadError||row!.reason||'現在価格が未確認です。').filter((reason,index,all)=>all.indexOf(reason)===index).join(' / ')}:{status:'ready' as const,checked,total:items.length};
}
