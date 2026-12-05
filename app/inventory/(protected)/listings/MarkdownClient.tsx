'use client';
import {loadMarkdownAction,refreshMarkdownAction,queueMarkdownAction,markdownJobStatusAction,markdownJobsAction,readSelectedPublicMarkdownAction,requestSelectedMarkdownPricesAction} from '@/app/actions/markdown';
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
export function MarkdownClient({initialData}:{initialData:MarkdownData|null}){return <MarkdownTable requestPrices={async rows=>{if(rows.some(row=>!row.updatedAt||!row.sourceSnapshotVersion))throw Error('商品を再読み込みしてください。');const result=await requestSelectedMarkdownPricesAction({snapshotVersion:rows[0].sourceSnapshotVersion!,items:rows.map(row=>({id:row.id,expectedUpdatedAt:row.updatedAt!}))});if('kind'in result)throw Error(result.message);return result;}} initialData={initialData?markdownDataView(initialData):null} loadData={load} readPublicPrice={async row=>{if(!row.source||!row.updatedAt||!row.source.channels.MERCARI_SHOPS.listingId)throw Error('商品を再読み込みしてください。');return readSelectedPublicMarkdownAction({id:row.id,expectedUpdatedAt:row.updatedAt,snapshotVersion:row.sourceSnapshotVersion!,listingId:row.source.channels.MERCARI_SHOPS.listingId});}} listJobs={jobs} getJob={status} plan={markdownViewPlan} submitData={async request=>{if(request.items.some(i=>!i.expectedUpdatedAt))throw Object.assign(Error('商品更新日時を確認してください。'),{rejected:true});const result=await queueMarkdownAction({...request,items:request.items.map(item=>({...item,expectedUpdatedAt:item.expectedUpdatedAt!}))});if('kind'in result&&result.kind==='rejected')throw Object.assign(Error(result.message),{rejected:true});return {jobId:(result as import('@/lib/listing/markdown').MarkdownJob).id};}}/>;}
