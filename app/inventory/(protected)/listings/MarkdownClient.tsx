'use client';
import {loadMarkdownAction,refreshMarkdownAction,queueMarkdownAction,markdownJobStatusAction,markdownJobsAction,publicMarkdownPriceAction} from '@/app/actions/markdown';
import {MarkdownTable} from './MarkdownTable';
import type {MarkdownData} from '@/lib/listing/markdown';
import {markdownDataView,markdownJobView,markdownViewPlan} from './markdownPresentation';
const load=async(refreshCatalog?:boolean)=>{
 if(!refreshCatalog)return markdownDataView(await loadMarkdownAction());
 const result=await refreshMarkdownAction();
 if(!result.ok)throw Error(result.message);
 return markdownDataView(await loadMarkdownAction());
};
const jobs=async()=>(await markdownJobsAction()).map(markdownJobView);
const status=async(id:string)=>{const job=await markdownJobStatusAction(id);if(!job)throw Error('処理を確認できません。');return markdownJobView(job);};
export function MarkdownClient({initialData}:{initialData:MarkdownData|null}){return <MarkdownTable initialData={initialData?markdownDataView(initialData):null} loadData={load} listJobs={jobs} getJob={status} plan={markdownViewPlan} readPublicPrice={publicMarkdownPriceAction} submitData={async request=>{if(request.items.some(i=>!i.expectedUpdatedAt))throw Object.assign(Error('商品更新日時を確認してください。'),{rejected:true});const result=await queueMarkdownAction({...request,items:request.items.map(item=>({...item,expectedUpdatedAt:item.expectedUpdatedAt!}))});if('kind'in result&&result.kind==='rejected')throw Object.assign(Error(result.message),{rejected:true});return {jobId:(result as import('@/lib/listing/markdown').MarkdownJob).id};}}/>;}
