import {aggregateSaleStock} from './saleStock';
import {inventoryCategoryIds} from '../inventory/categories';
type Item=Record<string,unknown>;
type Masters={id:string;name:string}[];
const norm=(v:unknown)=>String(v??'').normalize('NFKC').replace(/\s+/g,'');
export const mainTitle=(v:string)=>v.replace(/^【[^】]+】\s*/,'').split(/\s*[（(\/]関連[:：]/)[0].trim();
export function soldBefore(row:Item,masters:Masters,order:string,received:string){
 return Date.parse(String(row.saleEndDate)+"T00:00:00+09:00")<Date.parse(received)&&Date.parse(String(row.updatedAt))<Date.parse(received)&&!!row.saleEndDate&&!!row.externalProductId&&row.externalProductId!==order&&
 masters.some(m=>inventoryCategoryIds(row).includes(m.id)&&/^(売り切れ|売却済み|発送完了|出荷完了|発送済み|出荷済み|出荷指示済み?)$/.test(m.name));
}
// Only use exact channel IDs supplied by the listing registry. Unknown rows block allocation.
export function allocatePage(rows:Item[],masters:Masters,order:string,units:number,received:string){
 if(!rows.length||rows.length>80||!Number.isSafeInteger(units)||units<1)return;
 const active=rows.filter(r=>!soldBefore(r,masters,order,received));
 if(!active.length)return;
 for(const row of active){
  if(!row.id||row.externalProductId||!(Date.parse(String(row.updatedAt))<Date.parse(received))||!Number.isSafeInteger(row.quantity)||Number(row.quantity)<1)return;
  try{aggregateSaleStock(row,Number(row.quantity),[row],masters);}catch{return;}
 }
 const first=active[0];
 // Different pieces on one page require positive identification. Never choose by scan order.
 if(active.length>1&&(!first.width||!first.depth||!first.height||!first.name||
  active.some(r=>['name','width','depth','height','unit','damageNotes','conditionRating','purchasePrice'].some(k=>r[k]!==first[k]))))return;
 const selected=active.sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt))||String(a.id).localeCompare(String(b.id)))[0];
 return Number(selected.quantity)>=units?selected:undefined;
}
export function physicalMatch(row:Item,title:string,detail:string,history:string){
 const body=norm(detail),condition=history.split('◎コンディション文')[1]?.trim().split(/\r?\n\s*\r?\n/)[0];
 if(!condition||norm(condition).length<35||!body.includes(norm(condition))||!mainTitle(title)||norm(mainTitle(String(row.name)))!==norm(mainTitle(title)))return false;
 return [['幅','width'],['奥行','depth'],['高さ','height']].every(([label,key])=>{
  const values=[...body.matchAll(new RegExp(label+':([0-9.]+)cm','g'))];
  return values.length===1&&Number(row[key])>0&&Number(values[0][1])===Number(row[key]);
 });
}
