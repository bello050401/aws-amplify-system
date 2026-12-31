import {createHash} from 'node:crypto';
import {inventoryCategoryIds} from '../inventory/categories';
import {parseCustomFields} from '../inventory/customFieldsCodecCore';
import {reserveCategory} from './search';
type Row=Record<string,unknown>;
export type SaleStockSnapshot={revalidatedFrom?:string;candidateIds?:string[];guards?:{id:string;version:string}[];quantity:number;fingerprint:string;members:{id:string;version:string;quantity:number}[]};
const parent=(r:Row)=>{const p=parseCustomFields(r.customFields)?.__belloStockSplit as {sourceInventoryId?:unknown}|undefined;return typeof p?.sourceInventoryId==='string'?p.sourceInventoryId:null;};
export function stockFamilyRoot(row:Row,byId:Map<string,Row>):string{
 let id=String(row.id),at=row;const seen=new Set<string>();
 while(parent(at)){if(seen.has(id)||seen.size>=30)throw Error('在庫分割の対応を確認してください。');seen.add(id);id=parent(at)!;const next=byId.get(id);if(!next)return id;at=next;}
 return id;
}
export function aggregateSaleStock(source:Row,remaining:number,rows:readonly Row[],masters:readonly {id:string;name:string}[],bindings:Record<string,string[]>={}):SaleStockSnapshot{
 if(!Number.isSafeInteger(remaining)||remaining<0)throw Error('販売可能数を確認してください。');
 const byId=new Map(rows.map(r=>[String(r.id),r]));byId.set(String(source.id),source);
 const root=stockFamilyRoot(source,byId),ownBindings=bindings[String(source.id)]??[];
 const saleIds=new Set(masters.filter(m=>['販売中','出品中','出品待ち'].includes(m.name)).map(m=>m.id));
 const excludedIds=new Set(masters.filter(m=>reserveCategory(m.name)||/^(?:売り切れ|売却済み|出荷指示済み?|発送済み|発送完了|出荷済み|出荷完了|破棄|廃棄|無償提供|寄付|保留|取り置き|売約済み|予約|入金待ち|未入金|業販(?:専用)?|出庫中|出庫予定|移動中|到着確認待ち|販売不可|補修待ち|撮影待ち)(?:$|[\s（(【])/.test(m.name)).map(m=>m.id));
 const sourceCustom=parseCustomFields(source.customFields),sourcePayment=sourceCustom?.__belloYahooPayment as {state?:string;quantityDeferred?:boolean}|undefined;
 const deferred=sourcePayment?.state==='WAITING'&&sourcePayment.quantityDeferred===true,sourceCats=inventoryCategoryIds(source);
 const sourceBlocked=masters.some(m=>sourceCats.includes(m.id)&&excludedIds.has(m.id)&&!(deferred&&['入金待ち','未入金'].includes(m.name)));
 // A positive recorded remainder becoming unavailable is a conflict, never evidence of zero stock.
 if(remaining>0&&(sourceBlocked||sourceCustom?.__belloWholesaleOnly||source.isDeleted||source.deletedAt||source.saleEndDate||source.listingPartition==='MERGED'||source.outboundBatchId||source.outboundArrivalBatchId||!sourceCats.some(id=>saleIds.has(id))&&!deferred))throw Error('売却後に元在庫の販売可能な状態が変更されています。数量を0に読み替えず、最新の在庫と売却を確認してください。');
 const members=[{id:String(source.id),version:String(source.updatedAt),quantity:remaining}];
 for(const [id,row] of byId){
  if(id===source.id)continue;
  const custom=parseCustomFields(row.customFields),cats=inventoryCategoryIds(row),payment=custom?.__belloYahooPayment as {state?:string}|undefined;
  if(row.deletedAt||row.isDeleted||row.saleEndDate||row.listingPartition==='MERGED'||row.outboundBatchId||row.outboundArrivalBatchId||custom?.__belloWholesaleOnly||payment?.state==='WAITING'||!cats.some(id=>saleIds.has(id))||cats.some(id=>excludedIds.has(id)))continue;
  const other=bindings[id]??[];
  const namespaces=['PRODUCT:','CHANNEL:BASE:','CHANNEL:MERCARI_SHOPS:','CHANNEL:YAHOO:'];
  const conflict=namespaces.some(ns=>{const a=ownBindings.filter(k=>k.startsWith(ns)),b=other.filter(k=>k.startsWith(ns));return a.length>0&&b.length>0&&!a.some(k=>b.includes(k));});
  // A stable split ancestry survives staff title/location edits. Explicit EC identity also works.
  const family=stockFamilyRoot(row,byId)===root,shared=ownBindings.some(key=>other.includes(key));
  if(conflict&&shared&&ownBindings.some(k=>k.startsWith("CHANNEL:")&&other.includes(k)))throw Error("共有ページの他販路が一致しません。");
  if(conflict||!family&&!shared)continue;
  if(row.unit!==source.unit||String(row.damageNotes??'')!==String(source.damageNotes??''))throw Error('同一商品の単位・状態が異なります。販売可能数を確認してください。');
  if(typeof row.quantity!=='number'||!Number.isSafeInteger(row.quantity)||row.quantity<0||typeof row.updatedAt!=='string')throw Error('同一商品の販売可能数を確認できません。');
  members.push({id,version:row.updatedAt,quantity:row.quantity});
 }
 members.sort((a,b)=>a.id.localeCompare(b.id));const quantity=members.reduce((n,m)=>n+m.quantity,0);
 if(!Number.isSafeInteger(quantity)||quantity>2147483647||members.length>80)throw Error('合算対象の在庫数量を確認してください。');
 // The source version has its own plan/desktop CAS and causal payment guard.
 // Peer versions remain part of this hash; a source-only settlement can continue.
 const fingerprint=createHash('sha256').update(JSON.stringify([root,members.map(m=>({...m,version:m.id===source.id?null:m.version})),[...byId.values()].map(r=>[r.id,r.id===source.id?null:r.updatedAt,bindings[String(r.id)]??[]]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))])).digest('hex');return {quantity,fingerprint,members,candidateIds:[...byId.keys()].sort(),guards:[...byId.values()].map(r=>({id:String(r.id),version:String(r.updatedAt)}))};
}

export function onlyEmptyOutbound(history:unknown,version:string){
 const h=history as {cursor?:number;entries?:{at:string;source:string;changes?:{field:string;kind:string;before?:{present:boolean};after?:{present:boolean;value:unknown}}[]}[]};
 const e=h?.entries?.[0],c=e?.changes?.[0];
 return h?.cursor===1&&h.entries?.length===1&&e?.at===version&&e.source==='在庫編集'&&e.changes?.length===1&&c?.field==='customFields.outboundName'&&c.kind==='value'&&c.before?.present===false&&c.after?.present===true&&c.after.value===null;
}
