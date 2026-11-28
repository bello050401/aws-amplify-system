import 'server-only';
import {createHash} from 'node:crypto';
import {GetCommand} from '@aws-sdk/lib-dynamodb';
import {createMercariHttpsRuntime} from './mercariBridge/webHttpRuntime';
import {WEB_HTTP_SHOP_ID} from './mercariBridge/webHttpDraftJob';
import {readManualSync} from './econveni/manualSync';
import {manualLinkKey} from './econveni/manualSyncModel';
import {EconveniHttpSession} from './econveni/httpSession';
import {withEconveniAccount} from './econveni/accountWorkflow';
import {econveniCredentialStore} from './econveni/credentials';
import {econveniStore,econveniDatabase,ECONVENI_WORKFLOW_TABLE} from './econveni/runtimeStore';
import type {WebHttpProductBinding} from './mercariBridge/webHttpProductStop';

export type MercariMutationIdentity={inventoryId:string;shopId:string;remoteProductId:string;managementCode:string|null;source:'native'|'econveni';fingerprint:string;productId?:string};
type BindingReader={readBinding:(inventoryId:string)=>Promise<WebHttpProductBinding|null>};
const fingerprint=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
/** Resolves established ownership only. It never creates a native link or a SKU.
 * Legacy callers must pin the authenticated remote variant/SKU and content proof.
 * verifyRemote=false is for repeated reads inside an already-open checked operation;
 * the initial operation must use the default fresh e-conveni channel read.
 */
export async function resolveMercariMutationIdentity(inventoryId:string,listingId:string,runtime?:BindingReader,options:{verifyRemote?:boolean}={}):Promise<MercariMutationIdentity>{
 const reader=runtime??createMercariHttpsRuntime();if(!reader)throw Error('メルカリShopsの接続設定を確認してください。');
 const native=await reader.readBinding(inventoryId);
 if(native){
  if(native.inventoryId!==inventoryId||native.shopId!==WEB_HTTP_SHOP_ID||native.remoteProductId!==listingId)throw Error('メルカリShopsの紐付けが変更されています。');
  return {...native,source:'native',fingerprint:fingerprint(['native',native])};
 }
 const manual=await readManualSync(inventoryId);
 const matches=manual.links.filter(link=>!link.disabled&&link.inventoryId===inventoryId&&manual.snapshot?.products.some(product=>product.productId===link.productId&&product.channels.MERCARI_SHOPS.state==='ACTIVE'&&product.channels.MERCARI_SHOPS.listingId===listingId));
 if(matches.length!==1)throw Error('メルカリShopsの手動連携先を一意に確認できません。EC出品で状態を取得してください。');
 const link=matches[0];
 const owner=(await econveniDatabase.send(new GetCommand({TableName:ECONVENI_WORKFLOW_TABLE,Key:{pk:'ECONVENI#MANUAL_OWNER#'+link.productId},ConsistentRead:true}))).Item;
 if(owner?.inventoryId&&owner.inventoryId!==inventoryId)throw Error('別の在庫との紐付けがあるため変更できません。');
 if(options.verifyRemote!==false){
  const session=new EconveniHttpSession();
  const current=await withEconveniAccount(econveniStore(inventoryId),session,()=>econveniCredentialStore.credentials(),()=>session.readExternalProduct(link.productId));
  if(current.productId!==link.productId||current.inventoryMarker&&current.inventoryMarker!==inventoryId||current.channels.MERCARI_SHOPS.state!=='ACTIVE'||current.channels.MERCARI_SHOPS.listingId!==listingId)throw Error('eコンビニの現在の出品先が変わりました。変更せず確認してください。');
 }
 return {inventoryId,shopId:WEB_HTTP_SHOP_ID,remoteProductId:listingId,managementCode:null,source:'econveni',productId:link.productId,fingerprint:fingerprint(['econveni',inventoryId,manualLinkKey(link),link.revision,link.productId,listingId,owner?.inventoryId??null])};
}
