import 'server-only';
import type {ObservedProductRead} from './mercariBridge/webHttpObservedProductContract';

export type WholesaleMercariProof={identityFingerprint:string;contentFingerprint:string;skuCode:string;variantId:string};
export function quantityProductTarget(product:ObservedProductRead,quantity:number):ObservedProductRead{
 if(!Number.isSafeInteger(quantity)||quantity<1||product.variants.length!==1)throw Error('単一商品の数量を確認してください。');
 return {...product,variants:[{...product.variants[0],quantity}]};
}
type WholesaleMercariPort={read:()=>Promise<ObservedProductRead>;identity:{fingerprint:string};verify:(before:ObservedProductRead,quantity:number,actor:string)=>Promise<void>;send:(before:ObservedProductRead,quantity:number,actor:string,check:()=>Promise<void>)=>Promise<void>};
/** Retired adapter: callers cannot open a wholesale remote mutation session. */
export async function openWholesaleMercari(_inventoryId:string,_listingId:string,_proof?:WholesaleMercariProof):Promise<WholesaleMercariPort>{
 void [_inventoryId,_listingId,_proof];
 throw Error('卸販売からメルカリShopsの数量は変更しません。');
}
export async function preflightWholesaleMercari(_inventoryId:string,_listingIds:string[],_quantity:number):Promise<Record<string,WholesaleMercariProof>>{
 void [_inventoryId,_listingIds,_quantity];
 throw Error('卸販売の数量処理は社内在庫のみです。');
}
