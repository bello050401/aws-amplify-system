import {possibleSplit,provenSplit} from './legacySplit';
import 'server-only';
import {ScanCommand,GetCommand,QueryCommand} from '@aws-sdk/lib-dynamodb';
import {inventoryDdb,inventoryTable} from '../inventory/categoryPersistence';
import {readInventoryBatch} from '../inventory/batchRead';
import {listCategories} from '../inventory/queries';
import {econveniDatabase,ECONVENI_WORKFLOW_TABLE,readEconveniCatalog} from '../listing/econveni/runtimeStore';
import {getChannelListing} from '../listing/service';
import {readManualSync} from '../listing/econveni/manualSync';
import {onlyEmptyOutbound,aggregateSaleStock,stockFamilyRoot,type SaleStockSnapshot} from './saleStock';
const fields=['sku','createdAt','sourceInventoryId','locationId','listingNotes','saleStartDate','width','height','depth','transactionDate','name','barcode','quantity','updatedAt','unit','damageNotes','categoryId','categoryIds','customFields','deletedAt','isDeleted','saleEndDate','listingPartition','outboundBatchId','outboundArrivalBatchId'];
/** Recheck page membership before dispatch, even for a pinned inventory batch. */
export async function readSaleStock(source:Record<string,unknown>,remaining:number,expected?:SaleStockSnapshot,prior?:SaleStockSnapshot,soldId?:string){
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
 // Pre-migration ZAICO transfers have no __belloStockSplit. Verify both histories,
 // including the original location and a matching quantity transfer; never edit either row.
 const peers=rows.filter(r=>possibleSplit(source,r)&&!pageKeys.has(String(r.id))&&stockFamilyRoot(r,byId)===r.id);
 if(peers.length>1)throw Error('旧在庫の分割先を一意に確認できません。');
 for(const peer of peers){
  async function history(id:unknown){
   const r=await inventoryDdb.send(new QueryCommand({TableName:inventoryTable('InventoryHistory'),IndexName:'inventoryHistoriesByInventoryIdAndChangedAt',KeyConditionExpression:'inventoryId=:id AND begins_with(changedAt,:day)',ExpressionAttributeValues:{':id':id,':day':peer.saleStartDate},Limit:100}));
   if(r.LastEvaluatedKey)throw Error('在庫分割の履歴照合が未完了です。');
   return r.Items??[];
  }
  const [before,after]=await Promise.all([history(source.id),history(peer.id)]);
  if(!provenSplit(source,peer,before,after))throw Error('旧在庫の移動記録が一致しません。');
  sharedIds.add(String(peer.id));
  for(const id of [source.id,peer.id]){
   const keys=pageKeys.get(String(id))??new Set<string>();
   keys.add('TRANSFER:'+peer.id);pageKeys.set(String(id),keys);
  }
 }
 const candidates=expected?rows:[source,...rows.filter(row=>row.id!==source.id&&(sharedIds.has(String(row.id))||stockFamilyRoot(row,byId)===root))];
 if(candidates.length>80)throw Error('合算対象の商品が多いため、対応を確認してください。');
 const pairs=await Promise.all(candidates.map(async row=>{
  const id=String(row.id),keys=['ECONVENI#MANUAL_LINK#'+id,'ECONVENI#INVENTORY#'+id];
  const results=await Promise.all(keys.map(pk=>econveniDatabase.send(new GetCommand({TableName:ECONVENI_WORKFLOW_TABLE,Key:{pk},ConsistentRead:true}))));
  const native=await Promise.all((['BASE','MERCARI_SHOPS'] as const).map(channel=>getChannelListing(id,channel)));
  const ids=results.flatMap(r=>{const item=r.Item;if(!item||item.disabled)return [];return [item.productId,item.save?.productId,...item.relatedProductIds??[]].filter((v):v is string=>typeof v==='string'&&!!v).map(v=>'PRODUCT:'+v);});ids.push(...[...pageKeys.get(id)??[]].filter(k=>!k.startsWith("CHANNEL:")||[...sharedIds].some(other=>other!==id&&pageKeys.get(other)?.has(k))),...native.flatMap(r=>r?.externalListingId?['CHANNEL:'+r.channel+':'+r.externalListingId]:[]));return [id,[...new Set(ids)].sort()] as const;
 }));
 const bindings=Object.fromEntries(pairs);
 const current:SaleStockSnapshot=aggregateSaleStock(source,remaining,candidates,masters,bindings);
 // Late readback only. A sold, non-selling sibling may have acquired shipping notes
 // after PC completion. Recompute the old digest with every live binding intact.
 if(soldId&&soldId!==source.id&&prior?.guards&&prior.quantity===current.quantity&&
    !prior.members.some(m=>m.id===soldId)&&!current.members.some(m=>m.id===soldId)){
  const before=prior.guards.find(g=>g.id===soldId);
  const sold=candidates.find(row=>row.id===soldId);
  if(before&&sold?.saleEndDate&&!sold.deletedAt&&!sold.isDeleted&&sold.updatedAt!==before.version){
   const projected=candidates.map(row=>row.id===soldId?{...row,updatedAt:before.version}:row);
   if(aggregateSaleStock(source,remaining,projected,masters,bindings).fingerprint===prior.fingerprint)current.revalidatedFrom=prior.fingerprint;
  }
 }
 // A single verified transition. History may be truncated, so never generalize to other snapshots.
 if(prior?.guards&&prior.fingerprint==='137c252ba8aa93288e8af0d7dd065d26b22ad2d0d575d8a6e81a7f08e0c260d3'&&
    current.fingerprint==='2da2a8a4b188c6da14316b370c6ecc913e92ecf69a6a591805588e15037d7da2'&&prior.quantity===current.quantity){
  const changed=current.guards?.filter(g=>!prior.guards?.some(p=>p.id===g.id&&p.version===g.version));
  const g=changed?.[0],before=prior.guards.find(p=>p.id===g?.id);
  if(changed?.length===1&&g&&before&&g.id!==source.id&&current.members.some(m=>m.id===g.id&&prior.members.some(p=>p.id===g.id&&p.quantity===m.quantity))){
   const r=(await inventoryDdb.send(new GetCommand({TableName:inventoryTable('Inventory'),ConsistentRead:true,Key:{id:g.id},ProjectionExpression:'updatedAt,editHistory'}))).Item;
   if(r?.updatedAt===g.version&&onlyEmptyOutbound(r?.editHistory,g.version)){
    const projected=candidates.map(row=>row.id===g.id?{...row,updatedAt:before.version}:row);
    if(aggregateSaleStock(source,remaining,projected,masters,bindings).fingerprint===prior.fingerprint)current.revalidatedFrom=prior.fingerprint;
   }
  }
 }
 return current;
}
