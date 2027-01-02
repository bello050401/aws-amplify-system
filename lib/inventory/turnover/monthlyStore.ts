import 'server-only';
import {readSavedFlashes} from '../../finance/store';
import {flashSummaries} from './savedFlash';
import {BatchGetCommand,ScanCommand,type ScanCommandOutput} from '@aws-sdk/lib-dynamodb';
import {inventoryDdb,inventoryTable} from '../categoryPersistence';
import {getMonthlyAggregates} from '../salesAggregateStore';
import {inventoryTrendValue} from '../salesInventoryTrend';
import {loadInventoryValue} from '../inventoryValueStore';
import {loadAnalysis} from '../analysis/reader';
import {isE2EFixtureModeActive} from '../e2eFixtures';
import {monthlyReport,currentKey,monthKey,monthNumber,type Report,type Sold} from './monthly';

export function validMonth(key:string){
 return /^20\d\d-(0[1-9]|1[0-2])$/.test(key)&&key<=currentKey();
}
async function sales(month:string){
 const rows:(Sold&{id:string})[]=[];
 let cursor:ScanCommandOutput['LastEvaluatedKey'];
 do{
  const page:ScanCommandOutput=await inventoryDdb.send(new ScanCommand({
   TableName:inventoryTable('Inventory'),ExclusiveStartKey:cursor,
   ProjectionExpression:'id,#title,salePrice,purchasePrice',
   ExpressionAttributeNames:{'#title':'name'},
   FilterExpression:'begins_with(saleEndDate,:month) AND attribute_not_exists(deletedAt) AND (attribute_not_exists(listingPartition) OR listingPartition <> :merged)',
   ExpressionAttributeValues:{':month':month+'-',':merged':'MERGED'}
  }));
  for(const row of page.Items??[])rows.push({id:row.id,name:row.name,salePrice:row.salePrice??null,purchasePrice:row.purchasePrice??null});
  cursor=page.LastEvaluatedKey;
 }while(cursor);
 return rows;
}
// Reuse the published sale IDs. Only read prices for the selected month.
// Older months without category snapshots use a projected month filter.
async function monthlyItems(month:string,ids:string[],count?:number){
 if(count===undefined||ids.length!==count||new Set(ids).size!==count)return sales(month);
 const table=inventoryTable('Inventory'),rows:(Sold&{id:string})[]=[];
 for(let i=0;i<ids.length;i+=100){
  const page=await inventoryDdb.send(new BatchGetCommand({RequestItems:{[table]:{
   Keys:ids.slice(i,i+100).map(id=>({id})),
   ProjectionExpression:'id,#title,salePrice,purchasePrice,saleEndDate,listingPartition,deletedAt',
   ExpressionAttributeNames:{'#title':'name'}
  }}}));
  for(const row of page.Responses?.[table]??[]){
   if('deletedAt' in row||row.listingPartition==='MERGED'||!row.saleEndDate?.startsWith(month+'-'))return sales(month);
   rows.push({id:row.id,name:row.name,salePrice:row.salePrice??null,purchasePrice:row.purchasePrice??null});
  }
 }
 return rows.length===count?rows:sales(month);
}
export async function loadMonth(month:string):Promise<Report>{
 if(!validMonth(month)||isE2EFixtureModeActive())throw Error('INVALID_MONTH');
 const now=new Date(),current=currentKey(),prev=monthKey(monthNumber(month)-1);
 const store=await getMonthlyAggregates([month]);
 const aggregate=store.aggregates.get(month);
 const stock=async(key:string)=>{
  const v=await inventoryTrendValue(key,loadInventoryValue,now,store.estimatedStockHistory?.[key]);
  return v.status==='ok'&&v.total!==undefined?{total:v.total,estimated:!!v.estimated,asOf:v.asOf}:null;
 };
 const [opening,closing,flashes,analysis]=await Promise.all([stock(prev),stock(month),
  readSavedFlashes().then(f=>flashSummaries(f,current)).catch(()=>null),
  loadAnalysis(inventoryDdb,inventoryTable('SalesAggregateSnapshot'),{target:'sales',generation:aggregate?.generation}).catch(()=>null)]);
 const build=analysis?.status==='ok'?analysis.build:null;
 const labels=new Map(build?.categories.map(c=>[c.id,c.label]));
 const facts=build?.sales.filter(x=>x.date?.startsWith(month+'-'))??[];
 const mapped=new Map(facts.filter(x=>x.category!=='__unknown__').map(x=>[x.inventoryId,x.category]));
 const items=await monthlyItems(month,facts.flatMap(x=>x.inventoryId?[x.inventoryId]:[]),build&&month>=build.metadata.coverageStart.slice(0,7)?aggregate?.count:undefined);
 const rows=items.map(i=>{const category=mapped.get(i.id);return {...i,category,label:category?labels.get(category):undefined};});
 const day=month===current?new Date(now.getTime()+32400000).getUTCDate():new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).getUTCDate();
 const result=monthlyReport(month,rows,opening,closing,day);
 const different=!aggregate||aggregate.totalSales!==result.totals.sales||aggregate.totalCost!==result.totals.cost||aggregate.count!==items.length;
 return {...result,flashes,first:store.firstSalesMonth??'2023-01',current,different,fallback:!build||month<build.metadata.coverageStart.slice(0,7)};
}
