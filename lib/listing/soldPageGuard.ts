import {QueryCommand} from '@aws-sdk/lib-dynamodb';
import {UNLISTED_SALE_MARKETS} from '@/lib/inventory/soldOutInput';
import {getInventoryRaw,inventoryDdb,inventoryTable} from '@/lib/inventory/categoryPersistence';

export const protectedPageMessage='売却元または売却先が不明なため、商品ページを保護しました。';
export function protectSoldPage(item:Record<string,unknown>|null|undefined,channel:string):boolean{
 if(!item||item.isDeleted||item.deletedAt)return true;
 try{
  const fields=typeof item.customFields==='string'?JSON.parse(item.customFields||'{}'):item.customFields;
  if(fields?.__belloYahooPayment?.state==='WAITING'&&channel==='YAHOO')return true;
  const market=String(item.market??'').normalize('NFKC').trim().toUpperCase();
  const source=/メルカリ|MERCARI/.test(market)?'MERCARI_SHOPS':/ヤフ|YAHOO/.test(market)?'YAHOO':/ベイス|BASE/.test(market)?'BASE':null;
  if((UNLISTED_SALE_MARKETS as readonly string[]).includes(market))return false;
  if(source)return source===channel;
  return Boolean(item.saleEndDate||item.externalProductId||fields?.__belloSale);
 }catch{return true;}
}
// A partial sale keeps the listing on the parent and writes the market to the child.
export async function protectedStop(id:string,channel:string,item?:Record<string,unknown>){
 if(protectSoldPage(item??await getInventoryRaw(id),channel))return true;
 let cursor:Record<string,unknown>|undefined;
 do{
  const page=await inventoryDdb.send(new QueryCommand({
   TableName:inventoryTable('InventoryHistory'),IndexName:'inventoryHistoriesByInventoryIdAndChangedAt',
   KeyConditionExpression:'inventoryId=:id',ExpressionAttributeValues:{':id':id},
   ProjectionExpression:'fieldName,newValue',ExclusiveStartKey:cursor,ScanIndexForward:false
  }));
  for(const row of page.Items??[]){
   if(row.fieldName!=='売却登録'&&row.fieldName!=='売却分を分割')continue;
   const market=JSON.parse(row.newValue).changes?.market;
   if(protectSoldPage({market,saleEndDate:true},channel))return true;
  }
  cursor=page.LastEvaluatedKey;
 }while(cursor);
 return false;
}
