import type {MarkdownViewData,MarkdownRowView,MarkdownJobView} from './MarkdownTable';
import {MARKDOWN_CHANNELS,planMarkdownRow,type MarkdownData,type MarkdownJob} from '@/lib/listing/markdown';
const labels={YAHOO:'ヤフオク',BASE:'BASE',MERCARI_SHOPS:'メルカリShops'};
export function markdownDataView(data:MarkdownData):MarkdownViewData{return {...data,items:data.items.map(row=>({...row,source:row,sourceSnapshotVersion:data.snapshotVersion,reason:row.blockReason,yahooPrice:row.channels.YAHOO.currentPrice,channels:MARKDOWN_CHANNELS.map(channel=>({channel,label:labels[channel],currentPrice:row.channels[channel].currentPrice,lastObservedPrice:row.channels[channel].lastObservedPrice,lastObservedAt:row.channels[channel].lastObservedAt,newPrice:null,difference:row.channels[channel].currentPrice!==null&&row.channels.YAHOO.currentPrice!==null?row.channels[channel].currentPrice!-row.channels.YAHOO.currentPrice!:null,reason:row.channels[channel].active?row.channels[channel].reason:'出品なし・変更対象外'}))}))};}
export function markdownJobView(job:MarkdownJob):MarkdownJobView{return {...job,terminal:job.status==='complete'||job.status==='attention',items:job.items.map(item=>({...item,channels:item.channels.map(channel=>({...channel,label:labels[channel.channel]}))}))};}
export function markdownViewPlan(row:MarkdownRowView,price:number){
 if(!row.source)return {valid:false,reason:'最新の商品情報を再読み込みしてください。',channels:row.channels};
 const result=planMarkdownRow(row.source,price);
 return {...result,channels:result.channels.map(c=>({...c,label:labels[c.channel],reason:row.channels.find(r=>r.channel===c.channel)?.reason}))};
}
