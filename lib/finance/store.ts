import 'server-only';
import {checkedHistory,historyKey,checkedDetails,detailsKey} from './pl';
import {flashKey,validateFlash} from './flash';
import {archiveKey,withConfirmed,matching,supplementKey} from './closing';
import {cookies} from 'next/headers';
import {fetchAuthSession} from 'aws-amplify/auth/server';
import {S3Client,GetObjectCommand,PutObjectCommand} from '@aws-sdk/client-s3';
import {runWithAmplifyServerContext} from '@/lib/amplify/serverUtils';
import outputs from '@/amplify_outputs.json';
import {parseSnapshot,type FinanceRecord,type FinanceView} from './model';
import {saveFinance,FINANCE_CURRENT as key,type FinanceStorage} from './persistence';

// Never register these private objects in KnowledgeDocument or its AI search index.
export async function storage(){return runWithAmplifyServerContext({nextServerContext:{cookies},operation:async ctx=>{const session=await fetchAuthSession(ctx);if(!session.credentials)throw Error('STORAGE_AUTH_UNAVAILABLE');return new S3Client({region:outputs.storage.aws_region,credentials:session.credentials,maxAttempts:2});}});}
async function adapter():Promise<FinanceStorage>{const s3=await storage();const Bucket=outputs.storage.bucket_name;return {
 read:async()=>{try{const r=await s3.send(new GetObjectCommand({Bucket,Key:key}),{abortSignal:AbortSignal.timeout(15000)});const raw=JSON.parse(await r.Body!.transformToString()) as FinanceRecord;parseSnapshot(raw.snapshot);if(!raw.version||!r.ETag)throw Error('INVALID_STORED_FINANCE');return {record:raw,etag:r.ETag};}catch(e){if((e as {name?:string}).name==='NoSuchKey')return {record:null,etag:null};throw e;}},
 put:async(Key,record,condition)=>{try{await s3.send(new PutObjectCommand({Bucket,Key,Body:JSON.stringify(record),ContentType:'application/json',CacheControl:'private, no-store',ServerSideEncryption:'AES256',...(condition.etag?{IfMatch:condition.etag}:condition.create?{IfNoneMatch:'*'}:{})}),{abortSignal:AbortSignal.timeout(15000)});}catch(e){if((e as {name?:string}).name==='PreconditionFailed')throw Error('VERSION_CONFLICT');throw e;}}
 };}
export async function readSavedFlashes(){
 const response=await (await storage()).send(new GetObjectCommand({Bucket:outputs.storage.bucket_name,Key:flashKey}),{abortSignal:AbortSignal.timeout(8000)});
 return validateFlash(JSON.parse(await response.Body!.transformToString()));
}
export async function readFinance():Promise<FinanceView>{const {record}=await(await adapter()).read();
 const view:FinanceView={version:record?.version??null,record};
 if(record)try{
  const result=await (await storage()).send(new GetObjectCommand({Bucket:outputs.storage.bucket_name,Key:supplementKey}),{abortSignal:AbortSignal.timeout(8000)});
  view.supplement=matching(JSON.parse(await result.Body!.transformToString()),record.snapshot);
 }catch{console.warn('MF_STATEMENT_UNAVAILABLE');}
 if(record?.snapshot.fiscalStatements?.length&&view.supplement)try{
  const r=await (await storage()).send(new GetObjectCommand({Bucket:outputs.storage.bucket_name,Key:archiveKey}),{abortSignal:AbortSignal.timeout(8000)});
  view.supplement=withConfirmed(view.supplement,record.snapshot,JSON.parse(await r.Body!.transformToString()));
 }catch{console.warn('CONFIRMED_BS_UNAVAILABLE');}
 if(record)try{
  view.flashes=await readSavedFlashes();
 }catch{view.flashUnavailable=true;}
 if(record?.snapshot.ledger)try{
  const r=await (await storage()).send(new GetObjectCommand({Bucket:outputs.storage.bucket_name,Key:detailsKey}),{abortSignal:AbortSignal.timeout(6000)});
  view.plDetails=checkedDetails(JSON.parse(await r.Body!.transformToString()),record.snapshot.ledger.months);
 }catch{console.warn('PL_DETAIL_UNAVAILABLE');}
 if(record)try{
  const result=await(await storage()).send(new GetObjectCommand({Bucket:outputs.storage.bucket_name,Key:historyKey}),{abortSignal:AbortSignal.timeout(8000)});
  view.kpiHistory=checkedHistory(JSON.parse(await result.Body!.transformToString()));
 }catch{console.warn('KPI_HISTORY_UNAVAILABLE');}
 return view;}
export async function importFinance(expectedVersion:string|null,input:unknown,owner:string){return saveFinance(await adapter(),expectedVersion,input,owner);}
