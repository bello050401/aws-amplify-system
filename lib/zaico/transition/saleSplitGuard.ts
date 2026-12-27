import {parseCustomFields} from '../../inventory/customFieldsCodecCore';
import {inventoryCategoryIds} from '../../inventory/categories';
import {equal,type SharedFields} from './protocol';
import type {Row} from './mapping';

export const SALE_SPLIT_HOLD='ZAICO売却分割の対応を確認するまで取込を保留します。';
export class SaleSplitHoldError extends Error{constructor(public inventoryIds:string[]){super(`${SALE_SPLIT_HOLD} 候補: ${inventoryIds.join(', ')}`);}}
const active=(row:Row)=>!row.deletedAt&&!row.isDeleted&&row.listingPartition!=='MERGED';
// Generated count/channel prefixes are not order identity. Normalize them only
// for a HOLD; this comparison never authorizes an adoption, merge or deletion.
export const saleSplitTitle=(value:unknown)=>typeof value==='string'?value.normalize('NFKC').trim()
 .replace(/^(?:【(?:在庫\d+|BASE|ヤフオク|メルカリショップ)】\s*)+/u,'').replace(/\s+/g,' '):'';
const text=(value:unknown)=>typeof value==='string'?value.trim():'';
const auctionRelated=(a:string,b:string)=>a===b||(/^[a-z]\d+$/i.test(a)&&/^\d+$/.test(b)&&a.slice(1)===b)||(/^[a-z]\d+$/i.test(b)&&/^\d+$/.test(a)&&b.slice(1)===a);

/** An unlinked sale-like source can race the local sale transaction. Missing
 * auction/price fields and freshly generated ZAICO barcodes are common in a
 * manual split, so the parent's normalized title is sufficient to HOLD, never
 * to link. Explicitly different full order IDs/markets remain unrelated. */
export function ambiguousSaleSplit(rows:Row[],fields:SharedFields,sourceId:string,saleLike:boolean):Row[]{
 if(!saleLike)return [];
 const id=text(fields.externalProductId),title=saleSplitTitle(fields.name),barcode=text(fields.barcode);
 return rows.filter(row=>{
  if(!active(row)||String(row.sourceInventoryId??'')===sourceId)return false;
  const custom=parseCustomFields(row.customFields),sale=custom?.__belloSale as Row|undefined;
  if(!row.sourceInventoryId&&!sale?.sourceInventoryId)return false;
  const other=text(row.externalProductId),market=text(row.market),remoteMarket=text(fields.market);
  if(market&&remoteMarket&&market!==remoteMarket)return false;
  if(id&&other&&!auctionRelated(id,other))return false;
  if(id&&other&&auctionRelated(id,other))return true;
  return !!((barcode&&barcode===text(row.barcode))||(title&&title===saleSplitTitle(row.name)));
 });
}
export function assertNoAmbiguousSaleSplit(rows:Row[],fields:SharedFields,sourceId:string,saleLike:boolean):void{
 const matches=ambiguousSaleSplit(rows,fields,sourceId,saleLike);
 if(matches.length)throw new SaleSplitHoldError(matches.map(row=>row.id));
}
export const saleLikeCategoryNames=(names:string[])=>names.some(name=>['売り切れ','未入金','入金待ち'].includes(name.normalize('NFKC').trim()));

/** Read-only checkpoint verification. VERIFIED is a confirmed worker baseline,
 * not a fresh network observation. Callers may therefore report its timestamp. */
export function verifySaleZaicoConsistency(input:{source:Row|undefined;sold:Row|undefined;states:Row[]}):{status:'VERIFIED'|'PENDING'|'REVIEW';issues:string[];sourceId?:string;soldSourceId?:string}{
 const issues:string[]=[];let pending=false;
 const {source,sold,states}=input;
 if(!source||!sold)return {status:'REVIEW',issues:['売却元または売却先の在庫を確認できません。']};
 if(source.id!==sold.id&&source.sourceInventoryId&&source.sourceInventoryId===sold.sourceInventoryId)issues.push('売却元と売却先のZAICO在庫IDが重複しています。');
 const relevant=new Set([source.id,sold.id]);
 for(const state of states)if(relevant.has(state.inventoryId)&&Array.isArray(state.saleSplitHolds)&&state.saleSplitHolds.length)issues.push('ZAICOの売却分割に未解決の照合があります。');
 for(const state of states)if(state.status==='ERROR'&&/売却|オークション/.test(String(state.error))&&
  (relevant.has(state.inventoryId)||[...relevant].some(id=>String(state.error).includes(id))))issues.push('ZAICOの売却分割に未解決の照合があります。');
 for(const row of [...new Map([source,sold].map(item=>[item.id,item])).values()]){
  const state=states.find(item=>item.inventoryId===row.id);
  if(!row.sourceInventoryId||!state?.remoteBase||state.sourceId!==String(row.sourceInventoryId)){pending=true;continue;}
  if(state.status!=='OK'){pending=true;continue;}
  const fields:Row={...row,categoryIds:inventoryCategoryIds(row)};
  for(const field of ['quantity','categoryIds','salePrice','saleEndDate','externalProductId','market']){
   if(!equal(fields[field]??null,state.remoteBase[field]??null)){pending=true;issues.push(`${row.id}: ZAICOの${field}は反映確認待ちです。`);}
  }
  if(!equal(inventoryCategoryIds(row),state.localBase?.categoryIds))pending=true;
 }
 return {status:issues.some(issue=>/重複|未解決/.test(issue))?'REVIEW':pending?'PENDING':'VERIFIED',issues,sourceId:source.sourceInventoryId,soldSourceId:sold.sourceInventoryId};
}
