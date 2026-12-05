import 'server-only';
import {loadWholesale} from './wholesaleServer';
import type {InventoryRole} from '@/lib/amplify/requireInventoryUser';
import {mercariPublicListingUrl,MARKDOWN_CHANNELS,type MarkdownData,type MarkdownQueueRequest} from './markdown';
import {markdownBindingContext,readMarkdownPriceCaches,markdownBindingFingerprint,readMarkdownBusyInventory,requestMarkdownPriceRead,MarkdownRequestRejected} from './markdownQueue';
import {readManualSync,refreshManualSync} from './econveni/manualSync';

export function validMarkdownRequest(value:unknown):value is MarkdownQueueRequest{
 if(!value||typeof value!=='object')return false;const r=value as MarkdownQueueRequest;
 return r.termsAccepted===true&&typeof r.mutationId==='string'&&/^[a-zA-Z0-9_-]{8,100}$/.test(r.mutationId)&&typeof r.snapshotVersion==='string'&&r.snapshotVersion.length>0&&r.snapshotVersion.length<100&&
 Array.isArray(r.items)&&r.items.length>0&&r.items.length<=50&&new Set(r.items.map(v=>v?.id)).size===r.items.length&&r.items.every(v=>v&&typeof v.id==='string'&&/^[a-zA-Z0-9-]{8,80}$/.test(v.id)&&typeof v.expectedUpdatedAt==='string'&&Number.isFinite(Date.parse(v.expectedUpdatedAt))&&Number.isSafeInteger(v.yahooPrice)&&v.yahooPrice>0);
}

export async function refreshMarkdownCatalog(role:InventoryRole){
  if(role!=='ADMIN'&&role!=='EDITOR')throw Error('編集権限がありません。');
  const {snapshot}=await readManualSync();
  const age=snapshot?Date.now()-Date.parse(snapshot.checkedAt):NaN;
  if(!(age>=0&&age<60000))await refreshManualSync();
}

/** The catalog proves linkage and activity only; its shared price is not a verified marketplace price. */
export async function loadMarkdown(role:InventoryRole):Promise<MarkdownData>{
 const [wholesale,ctx]=await Promise.all([loadWholesale(role),markdownBindingContext()]);const {manual}=ctx;
 if(wholesale.snapshotVersion!==(manual.snapshot?.version??null))throw Error('同期情報が更新されました。再読み込みしてください。');
 const [caches,busy]=await Promise.all([readMarkdownPriceCaches(wholesale.items.map(i=>i.id)),readMarkdownBusyInventory(ctx.bindings)]);
 const stale=!manual.snapshot||!Number.isFinite(Date.parse(manual.snapshot.checkedAt))||Date.parse(manual.snapshot.checkedAt)>Date.now()+1000||Date.now()-Date.parse(manual.snapshot.checkedAt)>30*60000;
 const items=wholesale.items.map(row=>{
  const bindings=ctx.bindings.get(row.id)??[],cache=caches.get(row.id),sameBinding=cache?.binding===markdownBindingFingerprint(bindings),age=cache?Date.now()-Date.parse(cache.checkedAt):NaN,fresh=cache&&cache.binding===markdownBindingFingerprint(bindings)&&Date.parse(cache.checkedAt)>=Date.parse(row.updatedAt)&&age>=0&&age<8*60000;
  const channels=Object.fromEntries(MARKDOWN_CHANNELS.map(channel=>{
   const matching=bindings.filter(p=>p.channel===channel),observed=fresh?cache?.observations[channel]:undefined,previous=sameBinding&&age>=0?cache?.observations[channel]:undefined;
   return [channel,{currentPrice:observed?.price??null,active:matching.length===1,listingId:matching[0]?.listingId??null,
    ...(previous?{lastObservedPrice:previous.price,lastObservedAt:cache!.checkedAt}:{}),reason:observed?undefined:matching.length?sameBinding&&age>=0&&cache?.errorChannel===channel?(fresh?'':'前回の確認: ')+cache.error:'現在価格が未確認です。商品を選んで価格確認を実行してください。':undefined}];
  })) as MarkdownData['items'][number]['channels'];
  const eligible=!busy.has(row.id)&&!stale&&!!fresh&&!cache?.error&&channels.YAHOO.active&&MARKDOWN_CHANNELS.every(c=>!channels[c].active||channels[c].currentPrice!==null);
  const mercari=bindings.find(b=>b.channel==='MERCARI_SHOPS');
  const remote=manual.snapshot?.products.find(p=>p.productId===mercari?.productId);
  // A validated public link is read-only; stale catalog information still blocks every write.
  const mercariPublicUrl=!busy.has(row.id)&&mercari?mercariPublicListingUrl(mercari.listingId,remote?.channels.MERCARI_SHOPS.listingUrl):undefined;
  return {...row,channels,eligible,priceReadCheckedAt:sameBinding&&age>=0?cache!.checkedAt:null,priceReadError:sameBinding&&age>=0?cache?.error:undefined,priceReadEligible:!busy.has(row.id)&&!stale&&channels.YAHOO.active,mercariPublicUrl,blockReason:eligible?undefined:busy.has(row.id)?'販売先の変更処理中、または前回の送信結果が未確定です。':stale?'eコンビニの出品情報を更新してください。':!bindings.length?'連携先の出品番号が未確認か重複しています。':!channels.YAHOO.active?'出品中のヤフオク商品がありません。':fresh&&cache?.error?cache.error:'現在価格が未確認です。②の商品選択と価格確認へ進んでください。'};
 });
 return {...wholesale,catalogStale:stale,items,unlinked:ctx.unlinked.map(({productId,title})=>({productId,title})),canEdit:role==='ADMIN'||role==='EDITOR',warnings:[...wholesale.warnings.filter(w=>!w.includes('業者間カテゴリー')).map(w=>w.replace('追加対象','値下げ対象'))]};
}

export type MarkdownPriceReadRequest={snapshotVersion:string;items:{id:string;expectedUpdatedAt:string}[]};
/** Explicit, version-checked selection only. Listing loads never request external observations. */
export async function requestSelectedMarkdownPrices(role:InventoryRole,request:MarkdownPriceReadRequest){
 if(role!=='ADMIN'&&role!=='EDITOR')throw new MarkdownRequestRejected('編集権限がありません。');
 if(!request||typeof request.snapshotVersion!=='string'||!request.snapshotVersion||request.snapshotVersion.length>=100||!Array.isArray(request.items)||!request.items.length||request.items.length>50||new Set(request.items.map(v=>v?.id)).size!==request.items.length||!request.items.every(v=>v&&typeof v.id==='string'&&/^[-a-zA-Z0-9]{8,80}$/.test(v.id)&&typeof v.expectedUpdatedAt==='string'&&Number.isFinite(Date.parse(v.expectedUpdatedAt))))throw new MarkdownRequestRejected('一度に50件までの商品を選択してください。');
 const before=await markdownBindingContext(),data=await loadMarkdown(role);
 if(data.snapshotVersion!==request.snapshotVersion||request.items.some(selected=>!data.items.some(row=>row.id===selected.id&&row.updatedAt===selected.expectedUpdatedAt&&row.priceReadEligible)))throw new MarkdownRequestRejected('商品・出品情報が変わりました。再読み込みしてください。');
 const after=await markdownBindingContext(),age=Date.now()-Date.parse(after.manual.snapshot?.checkedAt??'');
 if(before.manual.snapshot?.version!==request.snapshotVersion||after.manual.snapshot?.version!==request.snapshotVersion||!(age>=0&&age<=30*60000)||request.items.some(item=>markdownBindingFingerprint(before.bindings.get(item.id)??[])!==markdownBindingFingerprint(after.bindings.get(item.id)??[])))throw new MarkdownRequestRejected('出品情報を再読み込みしてください。');
 const selected=new Map(request.items.map(item=>[item.id,after.bindings.get(item.id)??[]]));
 if((await readMarkdownBusyInventory(selected)).size)throw new MarkdownRequestRejected('販売先の変更処理中です。しばらくして再確認してください。');
 const receipts:{id:string;requestedAt:string}[]=[];
 for(const item of request.items){const receipt=await requestMarkdownPriceRead(item.id,selected.get(item.id)!);if(receipt.kind==='blocked')throw new MarkdownRequestRejected('前回の価格確認、または別の商品の確認が完了待ちです。結果を再読み込みしてから確認してください。');receipts.push({id:item.id,requestedAt:receipt.requestedAt});}
 return {requested:request.items.length,requestedAt:receipts[0].requestedAt,items:receipts};
}
