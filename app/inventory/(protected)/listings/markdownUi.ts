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
