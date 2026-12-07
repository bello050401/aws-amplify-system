import 'server-only';
import {ScanCommand,GetCommand} from '@aws-sdk/lib-dynamodb';
import {inventoryDdb,inventoryTable} from '../inventory/categoryPersistence';
import {readInventoryBatch} from '../inventory/batchRead';
import {listCategories} from '../inventory/queries';
import {econveniDatabase,ECONVENI_WORKFLOW_TABLE,readEconveniCatalog} from '../listing/econveni/runtimeStore';
import {getChannelListing} from '../listing/service';
import {readManualSync} from '../listing/econveni/manualSync';
import {aggregateSaleStock,stockFamilyRoot,type SaleStockSnapshot} from './saleStock';
const fields=['name','barcode','quantity','updatedAt','unit','damageNotes','categoryId','categoryIds','customFields','deletedAt','isDeleted','saleEndDate','listingPartition','outboundBatchId','outboundArrivalBatchId'];
/** Discovery is performed once per review. Execution checks only the pinned candidate IDs. */
export async function readSaleStock(source:Record<string,unknown>,remaining:number,expected?:SaleStockSnapshot){
 const masters=await listCategories();let rows:Record<string,unknown>[];
 if(expected?.candidateIds){rows=[...(await readInventoryBatch(inventoryDdb,inventoryTable('Inventory'),expected.candidateIds,undefined,fields)).values()];if(rows.length!==expected.candidateIds.length)throw Error('合算対象の在庫が変更されています。');}
 else{
  rows=[];let cursor:Record<string,unknown>|undefined;
  for(let page=0;page<30;page++){
   const r=await inventoryDdb.send(new ScanCommand({TableName:inventoryTable('Inventory'),ConsistentRead:true,Limit:1000,ExclusiveStartKey:cursor,ProjectionExpression:'id,'+fields.map((_,i)=>'#f'+i).join(','),ExpressionAttributeNames:Object.fromEntries(fields.map((f,i)=>['#f'+i,f]))}));
   rows.push(...r.Items??[]);cursor=r.LastEvaluatedKey;if(!cursor)break;
  }
  if(cursor)throw Error('同一商品の在庫照合を最後まで取得できませんでした。');
 }
 const byId=new Map(rows.map(r=>[String(r.id),r]));byId.set(String(source.id),source);const root=stockFamilyRoot(source,byId);
 let sharedIds=new Set<string>();
 if(!expected){
  const nativeRows:Record<string,unknown>[]=[];let key:Record<string,unknown>|undefined;
  for(let page=0;page<30;page++){const result=await inventoryDdb.send(new ScanCommand({TableName:inventoryTable('ChannelListing'),ConsistentRead:true,ExclusiveStartKey:key,ProjectionExpression:'inventoryId,channel,externalListingId,deletedAt'}));nativeRows.push(...result.Items??[]);key=result.LastEvaluatedKey;if(!key)break;}
  if(key)throw Error('販売先の紐付けを最後まで照合できませんでした。');
  const [manual,workflows]=await Promise.all([readManualSync(),readEconveniCatalog()]);
  const ownProducts=new Set([...manual.links.filter(l=>l.inventoryId===source.id&&!l.disabled).map(l=>l.productId),...workflows.filter(w=>w.inventoryId===source.id).flatMap(w=>w.save.productId?[w.save.productId]:[])]);
  const ownNative=new Set(nativeRows.filter(r=>r.inventoryId===source.id&&!r.deletedAt&&r.externalListingId).map(r=>JSON.stringify([r.channel,r.externalListingId])));
  sharedIds=new Set([...nativeRows.filter(r=>!r.deletedAt&&ownNative.has(JSON.stringify([r.channel,r.externalListingId]))).map(r=>String(r.inventoryId)),...manual.links.filter(l=>!l.disabled&&ownProducts.has(l.productId)).map(l=>l.inventoryId),...workflows.filter(w=>w.save.productId&&ownProducts.has(w.save.productId)).map(w=>w.inventoryId)]);
 }
 const candidates=expected?rows:[source,...rows.filter(row=>row.id!==source.id&&(sharedIds.has(String(row.id))||stockFamilyRoot(row,byId)===root))];
 if(candidates.length>80)throw Error('合算対象の商品が多いため、対応を確認してください。');
 const pairs=await Promise.all(candidates.map(async row=>{
  const id=String(row.id),keys=['ECONVENI#MANUAL_LINK#'+id,'ECONVENI#INVENTORY#'+id];
  const results=await Promise.all(keys.map(pk=>econveniDatabase.send(new GetCommand({TableName:ECONVENI_WORKFLOW_TABLE,Key:{pk},ConsistentRead:true}))));
  const native=await Promise.all((['BASE','MERCARI_SHOPS'] as const).map(channel=>getChannelListing(id,channel)));
  const ids=results.flatMap(r=>{const item=r.Item;if(!item||item.disabled)return [];return [item.productId,item.save?.productId,...item.relatedProductIds??[]].filter((v):v is string=>typeof v==='string'&&!!v).map(v=>'PRODUCT:'+v);});ids.push(...native.flatMap(r=>r?.externalListingId?['CHANNEL:'+r.channel+':'+r.externalListingId]:[]));return [id,[...new Set(ids)].sort()] as const;
 }));
 return aggregateSaleStock(source,remaining,candidates,masters,Object.fromEntries(pairs));
}
