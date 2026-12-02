import 'server-only';
import {getInventoryRaw} from '../inventory/categoryPersistence';
import {markdownBindingContext,markdownBindingFingerprint,readMarkdownBusyInventory} from './markdownQueue';
import {mercariPublicListingUrl} from './markdown';
import {readPublicMarkdownPrice,type PublicMarkdownPrice} from './markdownPublic';
export type PublicMarkdownRequest={id:string;expectedUpdatedAt:string;snapshotVersion:string;listingId:string};
/** Read a single explicitly selected bound product. Never queues, caches or mutates a marketplace. */
export async function inspectSelectedPublicMarkdown(request:PublicMarkdownRequest):Promise<PublicMarkdownPrice>{
 if(!request||!/^[-a-zA-Z0-9]{8,80}$/.test(request.id)||!Number.isFinite(Date.parse(request.expectedUpdatedAt))||typeof request.snapshotVersion!=='string'||!/^[A-Za-z0-9]{8,64}$/.test(request.listingId))throw Error('商品情報を再読み込みしてください。');
 const before=await markdownBindingContext(),bindings=before.bindings.get(request.id)??[];
 const binding=bindings.find(b=>b.channel==='MERCARI_SHOPS'&&b.listingId===request.listingId),item=await getInventoryRaw(request.id);
 if(before.manual.snapshot?.version!==request.snapshotVersion||!binding||!item||item.updatedAt!==request.expectedUpdatedAt||item.isDeleted||item.deletedAt||item.saleEndDate||!(Number(item.quantity)>0))throw Error('商品・出品の紐付けが変更されています。');
 const url=mercariPublicListingUrl(binding.listingId,before.manual.snapshot?.products.find(p=>p.productId===binding.productId)?.channels.MERCARI_SHOPS.listingUrl);
 if(!url||(await readMarkdownBusyInventory(new Map([[request.id,bindings]]))).has(request.id))throw Error('商品・処理状況を再確認してください。');
 const result=await readPublicMarkdownPrice(binding.listingId,url);
 const after=await markdownBindingContext(),current=await getInventoryRaw(request.id);
 if(after.manual.snapshot?.version!==request.snapshotVersion||markdownBindingFingerprint(after.bindings.get(request.id)??[])!==markdownBindingFingerprint(bindings)||current?.updatedAt!==request.expectedUpdatedAt||(await readMarkdownBusyInventory(new Map([[request.id,bindings]]))).has(request.id))throw Error('確認中に商品情報が変わりました。再読み込みしてください。');
 return result;
}
