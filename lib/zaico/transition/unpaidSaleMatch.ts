import {parseCustomFields} from '../../inventory/customFieldsCodecCore';
import {inventoryCategoryIds} from '../../inventory/categories';
import type {Row} from './mapping';
import {equal,type SharedFields} from './protocol';

/** Only an exact auction + quantity + sale state can reuse an unpaid split.
 * A barcode/title is shared by the remainder and cannot identify the sold stock. */
export function unpaidSaleMatch(rows:Row[],fields:SharedFields,sourceId:string){
 const waiting=rows.filter(row=>{
  const custom=parseCustomFields(row.customFields),payment=custom?.__belloYahooPayment as Row|undefined,sale=custom?.__belloSale as Row|undefined;
  return !row.deletedAt&&!row.isDeleted&&row.listingPartition!=='MERGED'&&['WAITING','APPLIED'].includes(payment?.state)&&!payment?.quantityDeferred&&sale?.sourceInventoryId;
 });
 if(!fields.externalProductId&&typeof fields.barcode==='string'&&fields.barcode&&waiting.some(row=>row.barcode===fields.barcode))throw Error('同じオークションの入金待ち売却在庫とバーコードが一致しています。出品IDを照合できるまでZAICO同期を保留します。');
 // A numeric-only source ID can be a truncated Yahoo auction ID. It must
 // never automatically create a second sale or be accepted as an exact link.
 // Use the recorded sale/payment identity only to HOLD for explicit review.
 if(typeof fields.externalProductId==='string'&&/^\d+$/.test(fields.externalProductId)&&waiting.some(row=>{
  const payment=parseCustomFields(row.customFields)?.__belloYahooPayment as Row|undefined;
  const auction=typeof payment?.auctionId==='string'?payment.auctionId.match(/^[a-z](\d+)$/i):null;
  return row.market==='ヤフオク'&&row.externalProductId===payment?.auctionId&&auction?.[1]===fields.externalProductId;
 }))throw Error('同じオークションの入金待ち売却在庫の出品IDが一部一致しています。完全な出品IDと取引記録を照合するまでZAICO同期を保留します。');
 if(fields.market!=='ヤフオク'||typeof fields.externalProductId!=='string'||!fields.externalProductId)return;
 const matches=rows.filter(row=>{
  const custom=parseCustomFields(row.customFields),payment=custom?.__belloYahooPayment as Row|undefined,sale=custom?.__belloSale as Row|undefined;
  return !row.deletedAt&&!row.isDeleted&&row.listingPartition!=='MERGED'&&['WAITING','APPLIED'].includes(payment?.state)&&!payment?.quantityDeferred&&sale?.sourceInventoryId&&payment?.auctionId===fields.externalProductId&&row.market==='ヤフオク'&&row.externalProductId===fields.externalProductId;
 });
 if(!matches.length)return;
 const exact=matches.filter(row=>(!row.sourceInventoryId||String(row.sourceInventoryId)===sourceId)&&row.quantity===fields.quantity&&!row.saleEndDate&&!fields.saleEndDate&&equal(inventoryCategoryIds(row),fields.categoryIds)&&row.salePrice===fields.salePrice&&!row.outboundBatchId&&!row.outboundArrivalBatchId);
 if(matches.length!==1||exact.length!==1)throw Error('同じオークションの入金待ち売却在庫があります。数量・カテゴリ・出品IDの対応を確認するまでZAICO同期を保留します。');
 return exact[0];
}
