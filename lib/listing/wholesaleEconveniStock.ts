import 'server-only';
import type {EconveniHttpSession} from './econveni/httpSession';
import {withEconveniAccount} from './econveni/accountWorkflow';
import type {econveniStore} from './econveni/runtimeStore';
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
export async function withWholesaleEconveni<T>(_job:WholesaleQuantityJob,_operation:(session:EconveniHttpSession,store:ReturnType<typeof econveniStore>)=>Promise<T>):Promise<T>{
 throw Error('卸販売からeコンビニの数量は変更しません。');
}
export async function observeWholesaleEconveni(_job:WholesaleQuantityJob,_target:WholesaleQuantityTarget):Promise<{done:boolean;safe:boolean;before:WholesaleEconveniBefore}>{
 throw Error('旧受付のEC数量処理は停止しています。');
}
