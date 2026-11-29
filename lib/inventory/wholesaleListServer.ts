import 'server-only';
import { ScanCommand } from '@aws-sdk/lib-dynamodb';
import {inventoryDdb,inventoryTable} from './categoryPersistence';
import {createCatalogReader} from './partnerCatalog/reader';
import {catalogCategories,catalogImageKey,type CatalogCategories} from './partnerCatalog/policy';
import {readCatalogPhoto} from './partnerCatalog/server';
import {wholesaleListItem,type PdfScope} from './wholesaleList';
const reader=createCatalogReader(inventoryDdb,inventoryTable);
export async function wholesaleListCategories(scope?:PdfScope):Promise<CatalogCategories>{
 const rows:Record<string,unknown>[]=[];let start:Record<string,unknown>|undefined;
 for(let page=0;;page++){
  if(page>=20)throw Error('CATEGORY_LIMIT');
  const r=await inventoryDdb.send(new ScanCommand({TableName:inventoryTable('Category'),ConsistentRead:true,ProjectionExpression:'id,#n,isActive,deletedAt',ExpressionAttributeNames:{'#n':'name'},Limit:250,ExclusiveStartKey:start}));
  rows.push(...r.Items??[]);if(!r.LastEvaluatedKey)break;start=r.LastEvaluatedKey;
 }
 const categories=catalogCategories(rows);
 if(scope)return categories;
 const ids=rows.filter(r=>r.isActive!==false&&!r.deletedAt&&typeof r.name==='string'&&r.name.normalize('NFKC').trim()==='業者間');
 if(ids.length>1)throw Error('DUPLICATE_WHOLESALE_CATEGORY');
 return {...categories,stages:new Map(ids.map(r=>[String(r.id),'listing' as const]))};
}
export async function loadWholesaleList(scope?:PdfScope){const categories=await wholesaleListCategories(scope);return (await reader.rows(categories)).flatMap(row=>{const item=wholesaleListItem(row,categories,scope);return item?[item]:[];}).sort((a,b)=>a.name.localeCompare(b.name,'ja')||a.id.localeCompare(b.id));}
export async function prepareWholesaleList(ids:string[],scope?:PdfScope){const categories=await wholesaleListCategories(scope),rows=await reader.byIds(ids),items=ids.map(id=>wholesaleListItem(rows.find(r=>r.id===id)??{},categories,scope));if(items.some(i=>!i))throw Error('対象商品の在庫・カテゴリが変わりました。再読み込みして選び直してください。');const keys=new Map(rows.map(row=>[String(row.id),catalogImageKey(row,0)]));return {items:items.filter(i=>i!==null),photo:async(id:string)=>{const key=keys.get(id);return key?(await readCatalogPhoto(key)).bytes:null;}};}
export async function wholesaleListPhoto(id:string,scope?:PdfScope){const categories=await wholesaleListCategories(scope),row=await reader.one(id);if(!row||!wholesaleListItem(row,categories,scope))throw Error('IMAGE_UNAVAILABLE');const key=catalogImageKey(row,0);if(!key)throw Error('IMAGE_UNAVAILABLE');return readCatalogPhoto(key);}
