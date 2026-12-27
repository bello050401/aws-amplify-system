'use server';
import {getInventoryRole,getVerifiedInventoryAccess} from '@/lib/amplify/requireInventoryUser';
import {loadMarkdown,refreshMarkdownCatalog,validMarkdownRequest} from '@/lib/listing/markdownServer';
import type {MarkdownQueueRequest,MarkdownJob} from '@/lib/listing/markdown';
import {enqueueMarkdown,markdownJobForActor,markdownJobsForActor,MarkdownRequestRejected} from '@/lib/listing/markdownQueue';
async function access(){const a=await getVerifiedInventoryAccess();if(a.kind!=='authorized'||a.role!=='ADMIN')throw Error('ログインしてください。');return a;}
export async function loadMarkdownAction(){const role=await getInventoryRole();if(role!=='ADMIN')throw Error('ログインしてください。');return loadMarkdown(role);}
export async function refreshMarkdownAction(){const a=await access();try{await refreshMarkdownCatalog(a.role);return {ok:true as const};}catch{return {ok:false as const,message:"eコンビニの出品情報を取得できませんでした。少し待ってから再試行してください。"};}}
export async function queueMarkdownAction(request:MarkdownQueueRequest):Promise<MarkdownJob|{kind:'rejected';message:string}>{
 const a=await access();if(a.role!=='ADMIN'&&a.role!=='EDITOR')return {kind:'rejected',message:'編集権限がありません。'};
 if(!validMarkdownRequest(request))return {kind:'rejected',message:'1円以上の整数価格で、一度に50件まで選択してください。'};
 if(!a.owner)return {kind:'rejected',message:'編集権限のあるアカウントでログインしてください。'};
 try{return await enqueueMarkdown(a.owner,request,(await loadMarkdown(a.role)).items);}
 catch(error){if(error instanceof MarkdownRequestRejected)return {kind:'rejected',message:error.message};throw error;}
}
export async function markdownJobStatusAction(jobId:string):Promise<MarkdownJob|null>{
 const a=await access();if(!/^[-a-zA-Z0-9_]{8,110}$/.test(jobId))throw Error('受付番号を確認してください。');
 return a.owner?markdownJobForActor(a.owner,jobId):null;
}
export async function markdownJobsAction():Promise<MarkdownJob[]>{
 const a=await access();if(!a.owner)return [];
 return markdownJobsForActor(a.owner);
}

export async function readSelectedPublicMarkdownAction(request:import('@/lib/listing/markdownPublicServer').PublicMarkdownRequest){
 const a=await access();if(a.role!=='ADMIN'&&a.role!=='EDITOR')throw Error('編集権限がありません。');
 const {inspectSelectedPublicMarkdown}=await import('@/lib/listing/markdownPublicServer');return inspectSelectedPublicMarkdown(request);
}

export async function requestSelectedMarkdownPricesAction(request:import('@/lib/listing/markdownServer').MarkdownPriceReadRequest){
 const a=await access();
 const {requestSelectedMarkdownPrices}=await import('@/lib/listing/markdownServer');
 try{return await requestSelectedMarkdownPrices(a.role,request);}
 catch(error){if(error instanceof MarkdownRequestRejected)return {kind:'rejected' as const,message:error.message};throw error;}
}
