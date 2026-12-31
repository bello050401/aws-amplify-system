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
/** Recheck page membership before dispatch, even for a pinned inventory batch. */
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
 const pageKeys=new Map<string,Set<string>>();
 {
  const nativeRows:Record<string,unknown>[]=[];let key:Record<string,unknown>|undefined;
  for(let page=0;page<30;page++){const result=await inventoryDdb.send(new ScanCommand({TableName:inventoryTable('ChannelListing'),ConsistentRead:true,ExclusiveStartKey:key,ProjectionExpression:'inventoryId,channel,externalListingId,deletedAt'}));nativeRows.push(...result.Items??[]);key=result.LastEvaluatedKey;if(!key)break;}
  if(key)throw Error('販売先の紐付けを最後まで照合できませんでした。');
  const [manual,workflows]=await Promise.all([readManualSync(),readEconveniCatalog()]);
  function add(id:string,key:string){
   if(!pageKeys.has(id))pageKeys.set(id,new Set());
   pageKeys.get(id)!.add(key);
  }
  for(const r of nativeRows)if(!r.deletedAt&&r.externalListingId)add(String(r.inventoryId),'CHANNEL:'+r.channel+':'+r.externalListingId);
  const products=new Map(manual.snapshot?.products.map(p=>[p.productId,p]));
  function product(id:string,pid:string){
   add(id,'PRODUCT:'+pid);
   const observed=products.get(pid);
   if(observed)for(const [channel,status] of Object.entries(observed.channels)){
    if(status.listingId)add(id,'CHANNEL:'+channel+':'+status.listingId);
   }
  }
  for(const l of manual.links)if(!l.disabled){
   for(const pid of [l.productId,...l.relatedProductIds??[]])product(l.inventoryId,pid);
   for(const [channel,status] of Object.entries(l.baseline??{}))if(!products.has(l.productId)&&status.listingId)add(l.inventoryId,'CHANNEL:'+channel+':'+status.listingId);
  }
  for(const w of workflows){
   if(w.save.productId)product(w.inventoryId,w.save.productId);
   for(const [channel,status] of Object.entries(w.channels))if(status.listingId)add(w.inventoryId,'CHANNEL:'+channel+':'+status.listingId);
  }
  const own=pageKeys.get(String(source.id));
  sharedIds=new Set([...pageKeys].filter(([,keys])=>[...keys].some(k=>own?.has(k))).map(([id])=>id));
  if([...sharedIds].some(id=>!byId.has(id)))throw Error('共有する在庫が変更されました。再照合してください。');
 }
 const candidates=expected?rows:[source,...rows.filter(row=>row.id!==source.id&&(sharedIds.has(String(row.id))||stockFamilyRoot(row,byId)===root))];
 if(candidates.length>80)throw Error('合算対象の商品が多いため、対応を確認してください。');
 const pairs=await Promise.all(candidates.map(async row=>{
  const id=String(row.id),keys=['ECONVENI#MANUAL_LINK#'+id,'ECONVENI#INVENTORY#'+id];
  const results=await Promise.all(keys.map(pk=>econveniDatabase.send(new GetCommand({TableName:ECONVENI_WORKFLOW_TABLE,Key:{pk},ConsistentRead:true}))));
  const native=await Promise.all((['BASE','MERCARI_SHOPS'] as const).map(channel=>getChannelListing(id,channel)));
  const ids=results.flatMap(r=>{const item=r.Item;if(!item||item.disabled)return [];return [item.productId,item.save?.productId,...item.relatedProductIds??[]].filter((v):v is string=>typeof v==='string'&&!!v).map(v=>'PRODUCT:'+v);});ids.push(...[...pageKeys.get(id)??[]].filter(k=>!k.startsWith("CHANNEL:")||[...sharedIds].some(other=>other!==id&&pageKeys.get(other)?.has(k))),...native.flatMap(r=>r?.externalListingId?['CHANNEL:'+r.channel+':'+r.externalListingId]:[]));return [id,[...new Set(ids)].sort()] as const;
 }));
 return aggregateSaleStock(source,remaining,candidates,masters,Object.fromEntries(pairs));
}
