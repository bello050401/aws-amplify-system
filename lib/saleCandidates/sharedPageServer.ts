import type {InventoryTransaction} from '../inventory/categoryPersistence';
import {parseBaseOrder} from "./baseOrders";
import {GetCommand,QueryCommand,ScanCommand} from '@aws-sdk/lib-dynamodb';
import {inventoryDdb as db,inventoryTable,getInventoryRaw} from '../inventory/categoryPersistence';
import {listCategories} from '../inventory/queries';
import {readManualSync} from '../listing/econveni/manualSync';
import {ECONVENI_WORKFLOW_TABLE as ec,readEconveniCatalog} from '../listing/econveni/runtimeStore';
import {EconveniHttpSession} from '../listing/econveni/httpSession';
import {withEconveniAccount} from '../listing/econveni/accountWorkflow';
import {econveniCredentialStore} from '../listing/econveni/credentials';
import {econveniStore} from '../listing/econveni/runtimeStore';
import {baseOrderOwner} from '../listing/econveni/saleAdjustment';
import {getAccessToken} from '../base/oauth';
import type {SaleCandidate} from './model';
import {allocatePage,physicalMatch,soldBefore,mainTitle} from './sharedPage';

export async function pageAllocation(c:SaleCandidate,ids:string[]){
 if(!ids.length||ids.length>80||!c.quantity)return;
 const rows=await Promise.all(ids.map(id=>getInventoryRaw(id)));
 if(rows.some(r=>!r))return;
 const masters=await listCategories();
 const items=rows.filter((r):r is NonNullable<typeof r>=>!!r);
 if(ids.length>1){
  const pick=allocatePage(items,masters,c.orderId,c.quantity,c.receivedAt);
  return pick?{item:pick}:undefined;
 }
 const prior=items[0],prod=c.baseProductId;
 if(c.channel!=='BASE'||c.source!=='BASE_API'||c.baseDispatchStatus!=='ordered'||c.warnings.length||
  !prod||!c.externalListingId||!/^\d+$/.test(c.externalListingId)||!soldBefore(prior,masters,c.orderId,c.receivedAt)||
  await baseOrderOwner(prod)!==ids[0]||prior.market!=='ベイス')return;
 const manual=await readManualSync(),old=manual.links.find(l=>l.inventoryId===ids[0]&&!l.disabled);
 if(!old||old.productId!==prod||old.relatedProductIds?.length||old.baseline.BASE.listingId!==c.externalListingId)return;
 const token=await getAccessToken();
 const res=await fetch('https://api.thebase.in/1/items/detail/'+c.externalListingId,{headers:{Authorization:'Bearer '+token},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw Error('BASE_PAGE_READ_FAILED');
 const b=(await res.json()).item;
 if(String(b?.item_id)!==c.externalListingId||String(b.identifier)!==prod||b.title!==c.name||typeof b.detail!=='string'||b.variations?.length||!Number.isSafeInteger(b.stock))return;
 // A replacement listing on another channel needs a verified stop of its predecessor.
 const observed=manual.snapshot?.products.find(p=>p.productId===prod);
 if(!observed||observed.inventoryMarker)return;
 const changed=(['YAHOO','MERCARI_SHOPS'] as const).filter(ch=>old.baseline[ch].listingId!==observed.channels[ch].listingId);
 if(changed.length){
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(String(prior.externalProductId)))return;
  const previous=await fetch('https://api.thebase.in/1/orders/detail/'+encodeURIComponent(String(prior.externalProductId)),{headers:{Authorization:'Bearer '+token},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
  if(!previous.ok)return;
  const matches=parseBaseOrder(await previous.json()).filter(x=>x.externalListingId===c.externalListingId&&x.baseProductId===prod&&x.orderId===prior.externalProductId);
  if(matches.length!==1)return;
  const plan=(await db.send(new GetCommand({TableName:ec,Key:{pk:'SALE_EC#'+matches[0].id},ConsistentRead:true}))).Item;
  if(plan?.sourceId!==prior.id||changed.some(ch=>!old.baseline[ch].listingId||!plan?.rows?.some((r:Record<string,unknown>)=>r.channel===ch&&r.state==='DONE'&&r.operation==='STOP'&&r.externalId===old.baseline[ch].listingId)))return;
 }
 const title=mainTitle(c.name);
 if(title.length<10)return;
 let cursor:Record<string,unknown>|undefined;
 const candidates:Record<string,unknown>[]=[];
 for(let page=0;page<30;page++){
  const r=await db.send(new ScanCommand({TableName:inventoryTable('Inventory'),ConsistentRead:true,ExclusiveStartKey:cursor,
   ProjectionExpression:'id,#n,saleEndDate,isDeleted,deletedAt',
   FilterExpression:'contains(#n,:prefix)',ExpressionAttributeNames:{'#n':'name'},ExpressionAttributeValues:{':prefix':title.split('/')[0].trim()}}));
  candidates.push(...(r.Items??[]).filter(x=>!x.saleEndDate&&!x.isDeleted&&!x.deletedAt&&mainTitle(String(x.name))===title));
  cursor=r.LastEvaluatedKey;if(!cursor)break;
 }
 if(cursor||candidates.length!==1)return;
 const dest=await getInventoryRaw(String(candidates[0].id));
 if(!dest||!allocatePage([dest],masters,c.orderId,c.quantity,c.receivedAt)||Number(dest.quantity)!==b.stock+c.quantity||
  manual.links.some(l=>l.inventoryId===dest.id)||(await readEconveniCatalog()).some(w=>w.inventoryId===dest.id||w.inventoryId===prior.id))return;
 const history=await db.send(new QueryCommand({TableName:inventoryTable('InventoryHistory'),IndexName:'inventoryHistoriesByInventoryIdAndChangedAt',KeyConditionExpression:'inventoryId=:i',ExpressionAttributeValues:{':i':dest.id},ScanIndexForward:false,Limit:25}));
 const doc=history.Items?.find(h=>h.fieldName==='出品情報');
 if(!physicalMatch(dest,c.name,b.detail,String(doc?.newValue??'')))return;
 const native=await db.send(new QueryCommand({TableName:inventoryTable('ChannelListing'),IndexName:'channelListingsByInventoryId',KeyConditionExpression:'inventoryId=:i',ExpressionAttributeValues:{':i':dest.id},Limit:1}));
 if(native.Count!==0||native.LastEvaluatedKey)return;
 return {item:dest,transfer:async(actor:string):Promise<InventoryTransaction>=>{
  const session=new EconveniHttpSession();
  return withEconveniAccount(econveniStore(ids[0]),session,()=>econveniCredentialStore.credentials(),async()=>{
  const remote=await session.readExternalProduct(prod);
  if(!remote||remote.productId!==prod||remote.inventoryMarker||remote.channels.BASE.listingId!==c.externalListingId||remote.title!==c.name)throw Error('PAGE_CHANGED');
  if((['BASE','YAHOO','MERCARI_SHOPS'] as const).some(ch=>observed.channels[ch].listingId!==remote.channels[ch].listingId||
   manual.links.some(l=>!l.disabled&&l.inventoryId!==prior.id&&remote.channels[ch].listingId&&l.baseline[ch].listingId===remote.channels[ch].listingId)))throw Error('PAGE_CHANGED');
  const now=new Date().toISOString();
  return [
   ...[prior].map(x=>({ConditionCheck:{TableName:inventoryTable('Inventory'),Key:{id:x.id},ConditionExpression:'updatedAt=:u',ExpressionAttributeValues:{':u':x.updatedAt}}})),
   {Update:{TableName:ec,Key:{pk:'ECONVENI#MANUAL_LINK#'+prior.id},UpdateExpression:'SET disabled=:y,unlinkedAt=:at,unlinkedBy=:b,revision=:n',ConditionExpression:'revision=:r AND productId=:p',ExpressionAttributeValues:{':y':true,':at':now,':b':actor,':n':old.revision+1,':r':old.revision,':p':prod}}},
   {Update:{TableName:ec,Key:{pk:'ECONVENI#MANUAL_OWNER#'+prod},UpdateExpression:'SET inventoryId=:i',ConditionExpression:'inventoryId=:o',ExpressionAttributeValues:{':i':dest.id,':o':prior.id}}},
   {Put:{TableName:ec,Item:{pk:'ECONVENI#MANUAL_LINK#'+dest.id,productId:prod,inventoryId:dest.id,inventoryName:dest.name,linkedAt:now,actor,remoteTitle:remote.title,revision:1,disabled:false,baseline:remote.channels},ConditionExpression:'attribute_not_exists(pk)'}},
   {Put:{TableName:ec,Item:{pk:'SALE_ALLOCATION#'+c.id,previous:old,actor,inventoryId:dest.id,orderId:c.orderId,at:now},ConditionExpression:'attribute_not_exists(pk)'}}
  ] satisfies InventoryTransaction;
  });
 }};
}
