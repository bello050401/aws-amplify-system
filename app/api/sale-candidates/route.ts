import {NextResponse} from 'next/server';
import {LambdaClient,InvokeCommand} from '@aws-sdk/client-lambda';
import {inventoryMutationSession} from '@/lib/inventory/mutationSession';
import {candidateStore,candidateConfig} from '@/lib/saleCandidates/store';
import {candidateKey} from '@/lib/saleCandidates/mailParser';
import {registerSoldOut} from '@/app/actions/soldOut';
import {getInventoryDetail} from '@/lib/inventory/queries';
import {bodyLimited,NO_STORE} from '@/lib/invoicing/gateway';
import {japanToday} from '@/lib/inventory/soldOutInput';
import {importBaseOrders} from '@/lib/saleCandidates/baseImport';
import {reviewPostSale,recoverBaseStop,PostSaleError} from '@/lib/saleCandidates/postSale';
import {enqueuePostSale,readPostSaleStatus,postSaleJobStatus} from '@/lib/saleCandidates/postSaleQueue';
import {readManualSync,refreshManualSync,linkExternalProduct,productFingerprint,ManualSyncError} from '@/lib/listing/econveni/manualSync';
import {inventoryThumbnails} from '@/lib/mobile/inventoryThumbnails';
import {withCurrentSaleSummary} from '@/lib/saleCandidates/listSummary';
import {automationStatus,retryAutomaticSale} from '@/lib/saleCandidates/automationStatus';
export const dynamic='force-dynamic';export const maxDuration=180;
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:NO_STORE});
export async function GET(request:Request){
 try{
  if((await inventoryMutationSession())?.role!=='ADMIN')return reply({error:'管理者のみ利用できます。'},403);
  const u=new URL(request.url),state=u.searchParams.get('state')==='DONE'?'DONE':'PENDING';
  if(u.searchParams.get('view')==='ec-guard'){
   const {items}=await candidateStore().list('DONE');
   const recent=items.filter(c=>['MERCARI','BASE','YAHOO'].includes(c.channel)&&c.result).slice(0,12);
   const auto=await automationStatus(recent.map(c=>c.id));
   return reply({sales:await Promise.all(recent.map(async c=>{
    const p=await readPostSaleStatus(c.id), origin=c.channel==='MERCARI'?'MERCARI_SHOPS':c.channel;
    const valid=p&&p.soldChannel===origin&&p.candidateId===c.id&&p.sourceId===c.result!.sourceId;
    return {id:c.id,name:c.name,origin,order:c.orderId,product:valid?p.productId:null,remaining:valid?p.availableQuantity??p.remaining:null,
     retry:!!valid&&auto.enabled&&auto.jobs[c.id]?.state==='SALE_AUTO_ATTENTION'&&p.state==='ATTENTION',
     rows:valid?p.rows.filter(r=>r.channel!==origin).map(r=>({channel:r.channel,state:r.state,message:r.message,externalId:r.externalId})):[]};
   }))});
  }
  const store=candidateStore(),[page,fees,status,baseStatus]=await Promise.all([store.list(state,u.searchParams.get('cursor')||undefined),store.config(),store.status(),store.baseStatus()]);
  const items=await withCurrentSaleSummary(page.items);
  const automation=await automationStatus(items.map(x=>x.id));
  const postSaleJobs=await postSaleJobStatus(items.map(x=>x.id),automation.jobs);
  return reply({items,cursor:page.cursor,fees,status,baseStatus,automation,postSaleJobs});
 }catch{return reply({error:'売却候補を取得できませんでした。'},503);}
}
export async function POST(request:Request){
 try{
  const session=await inventoryMutationSession();if(session?.role!=='ADMIN')return reply({error:'管理者のみ利用できます。'},403);
  const origin=request.headers.get('origin');
  if(request.headers.get('x-bello-sale-candidates')!=='1'||request.headers.get('sec-fetch-site')==='cross-site'||origin&&origin!==(process.env.BELLO_MOBILE_PUBLIC_ORIGIN||new URL(request.url).origin))return reply({error:'許可されていない操作です。'},403);
  const b=await bodyLimited(request),store=candidateStore();
  if(b.action==='automation-retry'){
   if(typeof b.id!=='string'||!/^[a-f0-9]{64}$/.test(b.id))return reply({error:'候補を確認してください。'},400);
   await retryAutomaticSale(b.id);return reply({ok:true});
  }
  if(b.action==='base-import')return reply(await importBaseOrders());
  if(b.action==='import'){
   const r=await new LambdaClient({region:process.env.AWS_REGION||'us-west-2',maxAttempts:1}).send(new InvokeCommand({FunctionName:candidateConfig().functionName,Payload:Buffer.from('{}')}));
   if(r.FunctionError||!r.Payload)throw Error('IMPORT_FAILED');
   const value=JSON.parse(Buffer.from(r.Payload).toString());return reply(value,value.ok?200:409);
  }
  if(b.action==='fees'){await store.configure(b.fees,session.owner);return reply({ok:true});}
  if(b.action==='direct'){
   if(typeof b.mutationId!=='string'||! /^[0-9a-f-]{36}$/i.test(b.mutationId))return reply({error:'入力内容を確認してください。'},422);
   const now=new Date().toISOString(),id=candidateKey('DIRECT',b.mutationId,'0');
   await store.put({id,state:'PENDING',channel:'DIRECT',source:'DIRECT',name:'直接取引',quantity:1,unitPrice:null,orderId:'',identifierType:'MANUAL',saleDate:japanToday(),receivedAt:now,createdAt:now,updatedAt:now,shipping:null,orderTotal:null,payment:'',warnings:[],orderLineCount:1});
   return reply({ok:true,candidate:await store.get(id)});
  }
  if(!/^[a-f0-9]{64}$/.test(b.id))return reply({error:'対象の候補を選び直してください。'},422);
  if(b.action==='delete'){await store.remove(b.id,session.owner);return reply({ok:true});}
  if(b.action==='ec-recover-base')return reply({ok:true,plan:await recoverBaseStop(b.id,session.owner,String(b.token??''),String(b.externalId??''))});
  if(b.action==='ec-review')return reply({ok:true,plan:await reviewPostSale(b.id,session.owner,b.packSizes)});
  if(b.action==='ec-status')return reply({ok:true,plan:await readPostSaleStatus(b.id)});
  if(b.action==='ec-confirm')return reply({ok:true,plan:await enqueuePostSale(b.id,session.owner,b.token,b.confirmed===true,b.terms===true)},202);
  if(['ec-link-load','ec-link-refresh','ec-link-save'].includes(b.action)){
   const candidate=await store.get(b.id);if(candidate?.state!=='DONE'||!candidate.result)throw Error('売却済みの商品を選択してください。');
   const item=await getInventoryDetail(candidate.result.sourceId);if(!item)throw Error('在庫を確認できません。');
   const data=b.action==='ec-link-save'?await linkExternalProduct({inventoryId:item.id,productId:b.productId??'',version:b.version??'',fingerprint:b.fingerprint??'',confirmed:b.confirmed===true},session.owner,true):await (b.action==='ec-link-refresh'?refreshManualSync():readManualSync());
   const photo=(await inventoryThumbnails([item]))[0];
   return reply({ok:true,item:{id:item.id,name:item.name,thumbnailUrl:photo?.thumbnailUrl??null},data,fingerprints:Object.fromEntries((data.snapshot?.products??[]).map(p=>[p.productId,productFingerprint(p)]))});
  }
  if(b.action==='confirm'){
   const candidate=await store.get(b.id);if(!candidate||candidate.state==='DELETED')return reply({error:'この候補は削除されています。'},409);
   const result=await registerSoldOut({...b.sale,sourceCandidateId:b.id});
   return reply(result,result.ok?200:result.code==='FORBIDDEN'?403:result.code==='INVALID'?422:409);
  }
  return reply({error:'操作を確認してください。'},422);
 }catch(e){if(e instanceof PostSaleError||e instanceof ManualSyncError)return reply({error:e.message},409);return reply({error:(e as Error).name==='ConditionalCheckFailedException'?'別の操作で状態が変わりました。再読み込みしてください。':'処理結果を確認できませんでした。再読み込みして確認してください。'},503);}
}
