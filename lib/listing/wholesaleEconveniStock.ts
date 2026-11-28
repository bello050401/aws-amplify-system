import 'server-only';
import {EconveniHttpSession,publicationQuantities} from './econveni/httpSession';
import {withEconveniAccount} from './econveni/accountWorkflow';
import {econveniStore} from './econveni/runtimeStore';
import {econveniCredentialStore} from './econveni/credentials';
import type {WholesaleQuantityJob,WholesaleQuantityTarget} from './wholesaleQuantityCore';
export type WholesaleEconveniBefore={fields:Record<string,string>;listings:Record<string,string|null>};
export function wholesaleEconveniFields(before:Record<string,string>,quantity:number,channels:('BASE'|'MERCARI_SHOPS')[]){
 if(!Number.isSafeInteger(quantity)||quantity<1)throw Error('数量を確認してください。');
 const result:Record<string,string>={};
 if(channels.includes('BASE')){if(!/^\d+$/.test(before.base_stock??''))throw Error('BASEの保存数量を確認できません。');result.base_stock=String(quantity);}
 if(channels.includes('MERCARI_SHOPS')){if(!/^:\d+(?::[^:\r\n]*:)?$/.test(before.mercariShops_variants??''))throw Error('メルカリShopsの保存数量を確認できません。');result.mercariShops_variants=before.mercariShops_variants.replace(/^:\d+/,':'+quantity);}
 return result;
}
export async function withWholesaleEconveni<T>(job:WholesaleQuantityJob,operation:(session:EconveniHttpSession,store:ReturnType<typeof econveniStore>)=>Promise<T>){const store=econveniStore(job.inventoryId),session=new EconveniHttpSession();return withEconveniAccount(store,session,()=>econveniCredentialStore.credentials(),()=>operation(session,store));}
export async function observeWholesaleEconveni(job:WholesaleQuantityJob,target:WholesaleQuantityTarget){return withWholesaleEconveni(job,async session=>{
 const remote=await session.readExternalProduct(target.productId),{values}=await session.saleProductFields(target.productId),channels=target.ecChannels??[];
 if(remote.inventoryMarker&&remote.inventoryMarker!==job.inventoryId)throw Error('eコンビニの在庫番号が変わりました。');
 const related=job.targets.filter(t=>t.productId===target.productId&&t.channel!=='ECONVENI');
 if(related.some(t=>remote.channels[t.channel as 'BASE'|'MERCARI_SHOPS'].state!=='ACTIVE'||remote.channels[t.channel as 'BASE'|'MERCARI_SHOPS'].listingId!==t.listingId))throw Error('eコンビニの出品情報が変わりました。');
 const expected=wholesaleEconveniFields(values,target.quantity,channels),prior=target.before as WholesaleEconveniBefore|undefined;
 const fields=Object.fromEntries(Object.keys(expected).map(key=>[key,values[key]])),listings=Object.fromEntries(Object.entries(remote.channels).map(([key,value])=>[key,value.listingId]));
 const sameIds=!prior||JSON.stringify(prior.listings)===JSON.stringify(listings),quantities=publicationQuantities(values);
 return {done:!!prior&&sameIds&&Object.entries(wholesaleEconveniFields(prior.fields,target.quantity,channels)).every(([key,value])=>fields[key]===value),safe:sameIds&&channels.every(channel=>quantities[channel]===target.beforeQuantity),before:{fields,listings}};
 });}
