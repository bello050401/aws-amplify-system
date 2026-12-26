import {baseOrderOwner,refreshBaseOrderLink} from '../../../lib/listing/econveni/saleAdjustment';
import {ScanCommand,TransactWriteCommand,type ScanCommandInput} from '@aws-sdk/lib-dynamodb';
import {inventoryDdb as db,inventoryTable,getInventoryRaw} from '../../../lib/inventory/categoryPersistence';
import {listCategories} from '@/lib/inventory/queries';
import {parseCustomFields} from '../../../lib/inventory/customFieldsCodecCore';
import {CHANNELS,type SaleCandidate} from '../../../lib/saleCandidates/model';
import {recordedActor,recordedPair} from '../../../lib/saleCandidates/recordedContinuation';
import {readSaleStock} from '@/lib/saleCandidates/saleStockServer';
import {readManualSync} from '../../../lib/listing/econveni/manualSync';
import {exactListingInventoryIds} from '../../../lib/saleCandidates/listingMatch';
import type {AutomationJob} from '../../../lib/saleCandidates/automationCore';

async function matching(input:ScanCommandInput){
 const rows:Record<string,unknown>[]=[];
 let key:ScanCommandInput['ExclusiveStartKey'];
 for(let i=0;i<30;i++){
  const page=await db.send(new ScanCommand({...input,ConsistentRead:true,ExclusiveStartKey:key}));
  rows.push(...page.Items??[]);key=page.LastEvaluatedKey;
  if(!key)return rows;
 }
 throw Error('RECORDED_SCAN_INCOMPLETE');
}
// Attach an existing sale to a notification. No inventory write, sale service, payment or fee mutation.
export async function attachRecorded(c:SaleCandidate,job:AutomationJob,table:string){
 if(c.channel==='DIRECT'||c.channel==='BASE'&&!['ordered','dispatched','shipping'].includes(c.baseDispatchStatus??''))return false;
 const inv=inventoryTable('Inventory');
 const rows=await matching({TableName:inv,FilterExpression:'market=:m AND externalProductId=:o',ExpressionAttributeValues:{':m':CHANNELS[c.channel].market,':o':c.orderId},ProjectionExpression:'id'});
 if(rows.length!==1)return false;
 const sold=await getInventoryRaw(String(rows[0].id));
 if(!sold)return false;
 const sale=parseCustomFields(sold.customFields)?.__belloSale as {sourceInventoryId?:string}|undefined;
 const owner=!sale&&c.source==='BASE_API'&&c.baseProductId&&Number(c.quantity)>1&&sold.name!==c.name?await baseOrderOwner(c.baseProductId):undefined;
 const source=owner?await getInventoryRaw(owner):sale?.sourceInventoryId&&sale.sourceInventoryId!==sold.id?await getInventoryRaw(sale.sourceInventoryId):sold;
 if(!source)return false;
 const result=recordedPair(c,sold,source,await listCategories());
 if(!result)return false;
 const channel=c.channel==='MERCARI'?'MERCARI_SHOPS':c.channel;
 if(owner&&c.baseProductId&&c.externalListingId){
  const existing=await exactListingInventoryIds('BASE',c.externalListingId);
  if(existing.some(i=>i!==owner)||!await refreshBaseOrderLink(owner,c.baseProductId,c.externalListingId,c.name))return false;
 }
 const manual=await readManualSync(result.sourceId);
 const links=manual.links.filter(l=>l.inventoryId===result.sourceId&&!l.disabled);
 if(links.length>1)return false;
 const link=links[0];
 const listing=c.externalListingId||(channel==='YAHOO'?c.orderId:link?.baseline[channel]?.listingId);
 if(!listing||link?.baseline[channel]?.listingId&&link.baseline[channel].listingId!==listing)return false;
 const ids=await exactListingInventoryIds(channel,listing);
 if(ids.length!==1||ids[0]!==source.id)return false;
 const siblings=await matching({TableName:table,FilterExpression:'orderId=:o AND channel=:c AND #s=:done',ExpressionAttributeNames:{'#s':'state'},ExpressionAttributeValues:{':o':c.orderId,':c':c.channel,':done':'DONE'},ProjectionExpression:'id'});
 if(siblings.length)return false;
 await readSaleStock(source,result.remainingQuantity);
 const now=new Date().toISOString();
 const proof={...(owner?{baseProductId:c.baseProductId}:{}),listing,productId:link?.productId,soldVersion:sold.updatedAt};
 await db.send(new TransactWriteCommand({TransactItems:[
  ...[...new Set([sold,source])].map(r=>({ConditionCheck:{TableName:inv,Key:{id:r.id},ConditionExpression:'updatedAt=:v',ExpressionAttributeValues:{':v':r.updatedAt}}})),
  {ConditionCheck:{TableName:table,Key:{id:job.id},ConditionExpression:'#v=:v',ExpressionAttributeNames:{'#v':'version'},ExpressionAttributeValues:{':v':job.version}}},
  {ConditionCheck:{TableName:table,Key:{id:'AUTOMATION_CONFIG'},ConditionExpression:'enabled=:yes',ExpressionAttributeValues:{':yes':true}}},
  {Put:{TableName:table,Item:{id:'RECORDED_EC:'+result.soldId+':'+c.orderId,candidateId:c.id},ConditionExpression:'attribute_not_exists(id)'}},
  {Update:{TableName:table,Key:{id:c.id},ConditionExpression:'#s=:pending AND updatedAt=:v AND orderId=:o AND attribute_not_exists(#r)',UpdateExpression:'SET #s=:done, #r=:result, recordedEc=:proof, completedBy=:actor, completedAt=:now, updatedAt=:now',ExpressionAttributeNames:{'#s':'state','#r':'result'},ExpressionAttributeValues:{':pending':'PENDING',':v':c.updatedAt,':o':c.orderId,':done':'DONE',':result':result,':proof':proof,':actor':recordedActor,':now':now}}}
 ]}));
 return true;
}
