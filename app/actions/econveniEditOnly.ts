'use server';
import {headers} from 'next/headers';
import {getInventoryRole,getCurrentInventoryUserSub} from '@/lib/amplify/requireInventoryUser';
import {withEditOnlyWorkflow} from '@/lib/listing/econveni/editOnly';
import {EditOnlyError,exactObject,editOnlyProductId,type EditOnlyChanges,type EditOnlyResult} from '@/lib/listing/econveni/editOnlyModel';
import {EconveniHttpError} from '@/lib/listing/econveni/httpSession';

async function authorize(){
 const [role,actor,h]=await Promise.all([getInventoryRole(),getCurrentInventoryUserSub(),headers()]);
 if(role!=='ADMIN'||!actor)throw Error('ADMIN_REQUIRED');
 // Next Server Actions already enforce Origin against Host. Require it here too,
 // including the cross-site fetch guard, before loading credentials or remote data.
 const origin=h.get('origin'),host=h.get('x-forwarded-host')||h.get('host');
 if(!origin||!host||h.get('sec-fetch-site')==='cross-site')throw Error('ORIGIN_REJECTED');
 let url:URL;try{url=new URL(origin);}catch{throw Error('ORIGIN_REJECTED');}
 if(!['https:','http:'].includes(url.protocol)||url.origin!==origin||url.host!==host||url.protocol==='http:'&&!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host))throw Error('ORIGIN_REJECTED');
 return actor;
}
function failure(error:unknown):EditOnlyResult{
 const message=error instanceof EditOnlyError?(error.code==='CONFLICT'?'登録内容が読み込み後に変更されています。再読み込みして変更内容を確認してください。':error.code==='EXPIRED'?'確認画面の有効期限が切れています。再読み込みしてください。':error.code==='VERIFY_REQUIRED'?'保存結果の読み戻し確認が必要です。再送しないでください。':'更新できる項目とeコンビニの商品画面を確認してください。'):error instanceof EconveniHttpError?'eコンビニへの接続または商品画面を確認できませんでした。保存結果が不明な場合は再送せず読み戻してください。':'処理を完了できませんでした。管理者のログイン状態を確認し、再読み込みしてください。';
 return {ok:false,message};
}
export async function loadEconveniProduct(productId:string):Promise<EditOnlyResult>{try{const actor=await authorize();editOnlyProductId(productId);return await withEditOnlyWorkflow(productId,actor,w=>w.load(productId));}catch(e){return failure(e);}}
export async function saveEconveniProduct(input:{productId:string;snapshotToken:string;changes:EditOnlyChanges;requestId:string}):Promise<EditOnlyResult>{try{const actor=await authorize();exactObject(input,['productId','snapshotToken','changes','requestId']);editOnlyProductId(input.productId);return await withEditOnlyWorkflow(input.productId,actor,w=>w.save(input));}catch(e){return failure(e);}}
export async function reconcileEconveniProduct(input:{productId:string;operationId:string}):Promise<EditOnlyResult>{try{const actor=await authorize();exactObject(input,['productId','operationId']);editOnlyProductId(input.productId);return await withEditOnlyWorkflow(input.productId,actor,w=>w.reconcile(input.productId,input.operationId));}catch(e){return failure(e);}}
