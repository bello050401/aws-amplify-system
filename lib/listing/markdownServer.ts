import 'server-only';
import {loadWholesale} from './wholesaleServer';
import type {InventoryRole} from '@/lib/amplify/requireInventoryUser';
import {mercariPublicListingUrl,MARKDOWN_CHANNELS,type MarkdownData,type MarkdownQueueRequest} from './markdown';
import {markdownBindingContext,readMarkdownPriceCaches,requestMarkdownPriceRead,markdownBindingFingerprint,readMarkdownBusyInventory} from './markdownQueue';
import {readManualSync,refreshManualSync} from './econveni/manualSync';
import {wakeMarkdown} from './markdownWake';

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
 const [caches,busy]=await Promise.all([readMarkdownPriceCaches(wholesale.items.map(i=>i.id)),readMarkdownBusyInventory(ctx.bindings)]);let pending=0;
 const stale=!manual.snapshot||!Number.isFinite(Date.parse(manual.snapshot.checkedAt))||Date.parse(manual.snapshot.checkedAt)>Date.now()+1000||Date.now()-Date.parse(manual.snapshot.checkedAt)>30*60000;
 const reads:Promise<void>[]=[];
 const items=wholesale.items.map(row=>{
  const bindings=ctx.bindings.get(row.id)??[],cache=caches.get(row.id),age=cache?Date.now()-Date.parse(cache.checkedAt):NaN,fresh=cache&&cache.binding===markdownBindingFingerprint(bindings)&&Date.parse(cache.checkedAt)>=Date.parse(row.updatedAt)&&age>=0&&age<8*60000;
  if(!stale&&(!fresh||!!cache?.error&&age>60000)&&bindings.some(b=>b.channel==='YAHOO')){pending++;reads.push(requestMarkdownPriceRead(row.id,bindings));}
  const channels=Object.fromEntries(MARKDOWN_CHANNELS.map(channel=>{
   const matching=bindings.filter(p=>p.channel===channel),observed=fresh?cache?.observations[channel]:undefined;
   return [channel,{currentPrice:observed?.price??null,active:matching.length===1,listingId:matching[0]?.listingId??null,
    reason:observed?undefined:matching.length?fresh&&cache?.errorChannel===channel?cache.error:'販売先の現在価格を確認中です。':undefined}];
  })) as MarkdownData['items'][number]['channels'];
  const eligible=!busy.has(row.id)&&!stale&&!!fresh&&!cache?.error&&channels.YAHOO.active&&MARKDOWN_CHANNELS.every(c=>!channels[c].active||channels[c].currentPrice!==null);
  const mercari=bindings.find(b=>b.channel==='MERCARI_SHOPS');
  const remote=manual.snapshot?.products.find(p=>p.productId===mercari?.productId);
  // A validated public link is read-only; stale catalog information still blocks every write.
  const mercariPublicUrl=!busy.has(row.id)&&mercari?mercariPublicListingUrl(mercari.listingId,remote?.channels.MERCARI_SHOPS.listingUrl):undefined;
  return {...row,channels,eligible,mercariPublicUrl,blockReason:eligible?undefined:busy.has(row.id)?'販売先の変更処理中、または前回の送信結果が未確定です。':stale?'eコンビニの出品情報を更新してください。':!bindings.length?'連携先の出品番号が未確認か重複しています。':!channels.YAHOO.active?'出品中のヤフオク商品がありません。':fresh&&cache?.error?cache.error:'販売先の現在価格を確認中です。しばらくして再読み込みしてください。'};
 });
 await Promise.all(reads);if(pending)await wakeMarkdown();
 return {...wholesale,items,unlinked:ctx.unlinked.map(({productId,title})=>({productId,title})),canEdit:role==='ADMIN'||role==='EDITOR',warnings:[...wholesale.warnings.filter(w=>!w.includes('業者間カテゴリー')).map(w=>w.replace('追加対象','値下げ対象')),...(pending?[`${pending}件の販売先価格をバックグラウンドで確認しています。再読み込みすると確認済みの価格を表示します。`]:[])]};
}
