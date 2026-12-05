import type {WholesaleRow} from './wholesale';
export const MARKDOWN_CHANNELS=['YAHOO','BASE','MERCARI_SHOPS'] as const;
export type MarkdownChannel=typeof MARKDOWN_CHANNELS[number];
export type MarkdownObservation={inventoryId:string;channel:MarkdownChannel;listingId:string;price:number;title:string;quantity:number;active:boolean;fingerprint:string;checkedAt:string};
export type MarkdownRow=WholesaleRow & {
 channels:Record<MarkdownChannel,{currentPrice:number|null;active:boolean;listingId:string|null;reason?:string;lastObservedPrice?:number;lastObservedAt?:string}>;
 priceReadEligible?:boolean;priceReadCheckedAt?:string|null;priceReadError?:string;eligible:boolean;blockReason?:string;mercariPublicUrl?:string;
};
export type MarkdownData={catalogStale?:boolean;items:MarkdownRow[];checkedAt:string|null;snapshotVersion:string|null;canEdit:boolean;unlinkedCount:number;ambiguousCount:number;unlinked?:{productId:string;title:string}[];warnings:string[]};
export type MarkdownQueueRequest={mutationId:string;snapshotVersion:string;termsAccepted:true;items:{id:string;expectedUpdatedAt:string;yahooPrice:number}[]};
export type MarkdownChannelResult={channel:MarkdownChannel;status:'queued'|'running'|'succeeded'|'failed'|'unknown'|'skipped';currentPrice:number|null;newPrice:number|null;message?:string};
export type MarkdownJob={id:string;status:'queued'|'running'|'complete'|'attention';createdAt:string;updatedAt:string;items:{id:string;name:string;channels:MarkdownChannelResult[]}[]};
export type MarkdownPlan={valid:boolean;reason?:string;channels:{channel:MarkdownChannel;currentPrice:number|null;newPrice:number|null;difference:number|null}[]};
const yen=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
/** Keep each marketplace's observed inclusive-price difference; never invent shipping. */
export function planMarkdownRow(row:MarkdownRow,yahooPrice:number):MarkdownPlan{
 const base=row.channels.YAHOO.currentPrice;
 const channels=MARKDOWN_CHANNELS.map(channel=>{const currentPrice=row.channels[channel].currentPrice;
  const difference=yen(base)&&yen(currentPrice)?currentPrice-base:null;
  return {channel,currentPrice,difference,newPrice:difference===null?null:yahooPrice+difference};});
 let reason=row.blockReason;
 if(!row.eligible)reason??='この商品は価格変更できません。';
 else if(!row.channels.YAHOO.active||!row.channels.YAHOO.listingId)reason='出品中のヤフオク商品を確認できません。';
 else if(!yen(yahooPrice))reason='変更価格は1円以上の整数で入力してください。';
 else if(!yen(base))reason='現在のヤフオク価格を確認できません。';
 else if(yahooPrice>=base)reason='現在のヤフオク価格より低い価格を入力してください。';
 else for(const p of channels){if(!row.channels[p.channel].active)continue;
  if(!row.channels[p.channel].listingId||p.difference===null||!yen(p.newPrice)){reason='販売先の現在価格・価格差額を確認できません。';break;}}
 if(!reason&&row.channels.MERCARI_SHOPS.active){const price=channels.find(c=>c.channel==='MERCARI_SHOPS')!.newPrice;if(price===null||price<300||price>9999999)reason='メルカリShopsの変更価格は300円〜9,999,999円で入力してください。';}
 return {valid:!reason,reason,channels};
}

export type MarkdownSort = 'default' | 'days-asc' | 'days-desc' | 'price-asc' | 'price-desc' | 'cost-asc' | 'cost-desc';
export const markdownSortOptions: {value:MarkdownSort;label:string}[] = [
 {value:'default',label:'標準順'},
 {value:'days-desc',label:'販売日数が長い順'},{value:'days-asc',label:'販売日数が短い順'},
 {value:'price-desc',label:'ヤフオク価格が高い順'},{value:'price-asc',label:'ヤフオク価格が安い順'},
 {value:'cost-desc',label:'原価が高い順'},{value:'cost-asc',label:'原価が安い順'},
];
export function sortMarkdownRows<T extends {sellingDays:number|null;totalCost:number|null}>(rows:T[],sort:MarkdownSort,price:(row:T)=>number|null):T[]{
 if(sort==='default')return rows;
 const value=(row:T)=>sort.startsWith('days')?row.sellingDays:sort.startsWith('cost')?row.totalCost:price(row);
 const direction=sort.endsWith('asc')?1:-1;
 return [...rows].sort((left,right)=>{
  const a=value(left),b=value(right);
  if(a===null)return b===null?0:1;
  if(b===null)return -1;
  return (a-b)*direction;
 });
}

/** Trial calculation only. These values can never authorize an external write. */
export function previewPublicMarkdown(row:MarkdownRow, current:string, yahoo:string):MarkdownPlan|null {
 if(!row.mercariPublicUrl||!/^\d+$/.test(current)||!/^\d+$/.test(yahoo))return null;
 const price=Number(current);
 if(!yen(price)||price<300||price>9999999)return null;
 return planMarkdownRow({...row,eligible:true,blockReason:undefined,channels:{
  ...row.channels,MERCARI_SHOPS:{...row.channels.MERCARI_SHOPS,currentPrice:price},
 }},Number(yahoo));
}

export function mercariPublicListingUrl(listingId:string,link:string|null|undefined):string|undefined {
 if(!link||!/^[A-Za-z0-9]{8,64}$/.test(listingId))return;
 try{
  const url=new URL(link);
  if(url.protocol!=='https:'||url.username||url.password||url.port)return;
  if((url.hostname==='mercari-shops.com'&&url.pathname==='/products/'+listingId)||
     (url.hostname==='jp.mercari.com'&&url.pathname==='/shops/product/'+listingId))
   return 'https://jp.mercari.com/shops/product/'+listingId;
 }catch{return;}
}

/** Reference calculation only; this result is never a price-change request or eligibility proof. */
export function referenceMarkdownPrices(row:MarkdownRow,yahooInput:string,mercariInput=''){
 if(!/^[1-9]\d*$/.test(yahooInput)||!yen(Number(yahooInput)))return null;
 const baseline=row.channels.YAHOO.currentPrice??row.channels.YAHOO.lastObservedPrice;
 if(!yen(baseline)||Number(yahooInput)>=baseline)return null;
 return {referenceOnly:true as const,channels:MARKDOWN_CHANNELS.map(channel=>{
  const c=row.channels[channel],publicPrice=channel==='MERCARI_SHOPS'&&!!row.mercariPublicUrl&&/^[1-9]\d*$/.test(mercariInput)&&Number(mercariInput)>=300&&Number(mercariInput)<=9999999?Number(mercariInput):null;
  const current=c.currentPrice??publicPrice??c.lastObservedPrice??null;
  const source=c.currentPrice!==null?'認証済み現在価格':publicPrice!==null?'公開価格（参考）':c.lastObservedPrice!==undefined?'過去確認価格（参考）':'未確認';
  const next=c.active&&yen(current)?Number(yahooInput)+current-baseline:null;
  const newPrice=yen(next)&&(channel!=='MERCARI_SHOPS'||next>=300&&next<=9999999)?next:null;
  return {channel,currentPrice:current,newPrice,source,checkedAt:c.currentPrice===null&&publicPrice===null?c.lastObservedAt:undefined};
 })};
}
