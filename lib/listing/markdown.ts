import type {WholesaleRow} from './wholesale';
export const MARKDOWN_CHANNELS=['YAHOO','BASE','MERCARI_SHOPS'] as const;
export type MarkdownChannel=typeof MARKDOWN_CHANNELS[number];
export type MarkdownObservation={inventoryId:string;channel:MarkdownChannel;listingId:string;price:number;title:string;quantity:number;active:boolean;fingerprint:string;checkedAt:string};
export type MarkdownRow=WholesaleRow & {
 channels:Record<MarkdownChannel,{currentPrice:number|null;active:boolean;listingId:string|null;reason?:string}>;
 eligible:boolean;blockReason?:string;
};
export type MarkdownData={items:MarkdownRow[];checkedAt:string|null;snapshotVersion:string|null;canEdit:boolean;unlinkedCount:number;ambiguousCount:number;unlinked?:{productId:string;title:string}[];warnings:string[]};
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
