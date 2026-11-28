'use server';
import {getInventoryRole,getVerifiedInventoryAccess} from '@/lib/amplify/requireInventoryUser';
import {loadMarkdown,validMarkdownRequest} from '@/lib/listing/markdownServer';
import type {MarkdownQueueRequest,MarkdownJob} from '@/lib/listing/markdown';
import {enqueueMarkdown,markdownJobForActor,markdownJobsForActor} from '@/lib/listing/markdownQueue';
async function access(){const a=await getVerifiedInventoryAccess();if(a.kind!=='authorized')throw Error('ログインしてください。');return a;}
export async function loadMarkdownAction(){const role=await getInventoryRole();if(!role)throw Error('ログインしてください。');return loadMarkdown(role);}
export async function queueMarkdownAction(request:MarkdownQueueRequest):Promise<MarkdownJob>{
 const a=await access();if(a.role!=='ADMIN'&&a.role!=='EDITOR')throw Error('編集権限がありません。');
 if(!validMarkdownRequest(request))throw Error('1円以上の整数価格で、一度に50件まで選択してください。');
 if(!a.owner)throw Error('編集権限のあるアカウントでログインしてください。');
 return enqueueMarkdown(a.owner,request,(await loadMarkdown(a.role)).items);
}
export async function markdownJobStatusAction(jobId:string):Promise<MarkdownJob|null>{
 const a=await access();if(!/^[-a-zA-Z0-9_]{8,110}$/.test(jobId))throw Error('受付番号を確認してください。');
 return a.owner?markdownJobForActor(a.owner,jobId):null;
}
export async function markdownJobsAction():Promise<MarkdownJob[]>{
 const a=await access();if(!a.owner)return [];
 return markdownJobsForActor(a.owner);
}
