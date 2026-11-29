import { eligibleStage, publicCatalogItem, type CatalogCategories, type Row } from './partnerCatalog/policy';
export interface WholesaleListItem { id:string; name:string; managementNumber:string; quantity:number; dimensions:{width:string|null;depth:string|null;height:string|null}; imageUrl:string|null }
export type PdfScope = "catalog";
export interface WholesaleListPorts { load(scope?:PdfScope):Promise<{items:WholesaleListItem[];imageHeaders?:Record<string,string>}>; export(ids:string[],scope?:PdfScope):Promise<void> }
/** Same sold/deleted/merged/positive-stock policy as external catalog; only the stage changes. */
export function wholesaleListItem(row:Row,categories:CatalogCategories,scope?:PdfScope):WholesaleListItem|null {
 if(!eligibleStage(row,categories))return null;
 const item=publicCatalogItem(row,categories,'wholesale');if(!item)return null;
 return {id:item.id,name:item.name,managementNumber:item.managementNumber,quantity:item.quantity,dimensions:item.dimensions,imageUrl:item.imageUrl?`/api/inventory/partner-catalog/wholesale/image?id=${encodeURIComponent(item.id)}${scope?"&scope=catalog":""}`:null};
}
export function wholesaleListSelection(value:unknown):string[]{
 const ids=(value as {ids?:unknown})?.ids;
 if(!Array.isArray(ids)||!ids.length||ids.length>100||new Set(ids).size!==ids.length||!ids.every(id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(id)))throw Error('1〜100件の商品を選択してください。');
 return ids;
}
