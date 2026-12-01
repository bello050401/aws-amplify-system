import type {WholesaleData, WholesaleRow, WholesaleSaveRequest,WholesaleSaveResult} from './wholesale';

export type WholesaleRecovery = {schema:1; owner:string; request:WholesaleSaveRequest; rows:WholesaleRow[];results?:WholesaleSaveResult['results']};
export interface WholesaleRecoveryStorage {
  getItem(key:string):string|null|Promise<string|null>;
  setItem(key:string,value:string):void|Promise<void>;
  removeItem(key:string):void|Promise<void>;
}
export const wholesaleRecoveryKey=(owner:string)=>'bello:wholesale-pending:v1:'+encodeURIComponent(owner);
const record=(value:unknown):value is Record<string,unknown>=>typeof value==='object'&&value!==null;
const validRequest=(v:unknown):v is WholesaleSaveRequest=>{
  if(!record(v)||typeof v.mutationId!=='string'||!v.mutationId||typeof v.snapshotVersion!=='string'||!v.snapshotVersion||!Array.isArray(v.items)||v.items.length===0||v.items.length>100)return false;
  const items:unknown[]=v.items;
  return items.every(i=>record(i)&&typeof i.id==='string'&&!!i.id&&typeof i.expectedUpdatedAt==='string'&&!!i.expectedUpdatedAt&&typeof i.quantity==='number'&&Number.isSafeInteger(i.quantity)&&i.quantity>0)&&new Set(items.map(i=>(i as Record<string,unknown>).id)).size===items.length;
};
export function parseWholesaleRecovery(raw:string|null,owner:string):WholesaleRecovery|null {
  if(raw===null)return null;
  const v=JSON.parse(raw) as WholesaleRecovery;
  if(v.schema!==1||v.owner!==owner||!validRequest(v.request)||!Array.isArray(v.rows)||v.rows.length!==v.request.items.length||v.rows.some(r=>!r||typeof r.name!=='string'||!v.request.items.some(i=>i.id===r.id))||new Set(v.rows.map(r=>r.id)).size!==v.rows.length)throw Error('保存中の業者間処理を読み取れません。新しい処理を開始せず、受付内容を確認してください。');
  if(v.results!==undefined&&(!Array.isArray(v.results)||v.results.length!==v.request.items.length||new Set(v.results.map(r=>r?.id)).size!==v.request.items.length||v.results.some(r=>!r||!v.request.items.some(i=>i.id===r.id)||!['saved','already','failed','unknown'].includes(r.status))))throw Error('保存結果を読み取れません。同じ受付内容で結果を確認してください。');
  return v;
}
export function wholesaleRecovery(request:WholesaleSaveRequest,rows:WholesaleRow[],owner:string,results?:WholesaleSaveResult['results']):WholesaleRecovery {
  return {schema:1,owner,request:JSON.parse(JSON.stringify(request)),...(results?.length?{results:JSON.parse(JSON.stringify(results))}:{}),rows:request.items.map(i=>{
    const r=rows.find(r=>r.id===i.id);
    return {id:i.id,name:r?.name??i.id,displayId:r?.displayId??i.id,imageUrl:null,updatedAt:i.expectedUpdatedAt,purchaseAmount:null,shipping:null,totalCost:r?.totalCost??null,sellingDays:null,quantity:r?.quantity??i.quantity,saleStartDate:null,alreadyWholesale:false};
  })};
}
export function restoreWholesaleData(data:WholesaleData,recovery:WholesaleRecovery):WholesaleData {
  // Stopped items may no longer be present in the active EC list. Keep the
  // original display rows for reconciliation, never create a new request.
  const ids=new Set(recovery.rows.map(r=>r.id));
  return {...data,items:[...recovery.rows.map(row=>{
    const result=recovery.results?.find(r=>r.id===row.id);
    if(result?.status!=='saved'&&result?.status!=='already')return row;
    const current=data.items.find(item=>item.id===row.id);
    return result.splitId?{...row,alreadyWholesale:false,ecQuantityPending:current?.ecQuantityPending??row.ecQuantityPending??false,ecQuantityMessage:current?.ecQuantityMessage??row.ecQuantityMessage,quantity:result.remainingQuantity??row.quantity,updatedAt:result.updatedAt??row.updatedAt}:{...row,alreadyWholesale:true};
  }),...data.items.filter(r=>!ids.has(r.id))]};
}
export function wholesaleRecoveryStore(storage:WholesaleRecoveryStorage,owner:string){
  const key=wholesaleRecoveryKey(owner);
  return {
    read:async()=>parseWholesaleRecovery(await storage.getItem(key),owner),
    write:async(value:WholesaleRecovery)=>{
      if(value.owner!==owner)throw Error('ログインした担当者が変わりました。');
      const prior=parseWholesaleRecovery(await storage.getItem(key),owner);
      if(prior&&JSON.stringify(prior.request)!==JSON.stringify(value.request))throw Error('この端末に別の受付があります。先に結果を確認してください。');
      await storage.setItem(key,JSON.stringify(value));
      const saved=parseWholesaleRecovery(await storage.getItem(key),owner);
      if(!saved||JSON.stringify(saved)!==JSON.stringify(value))throw Error('受付内容を端末に保存できませんでした。');
    },
    clear:async(mutationId:string)=>{
      const prior=parseWholesaleRecovery(await storage.getItem(key),owner);
      if(prior?.request.mutationId===mutationId)await storage.removeItem(key);
    },
  };
}
