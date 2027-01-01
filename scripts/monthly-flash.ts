import {GetObjectCommand,PutObjectCommand,S3Client} from '@aws-sdk/client-s3';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {flashKey,flashView,validateFlash,type Flash} from '../lib/finance/flash';
import outputs from '../amplify_outputs.json';

// Only the private management forecast is writable. No MF or ledger writes.
async function main(){
 const {bucket_name:Bucket,aws_region:region}=outputs.storage;
 const s3=new S3Client({region});
 async function read(){
  try{
   const r=await s3.send(new GetObjectCommand({Bucket,Key:flashKey}));
   if(!r.ETag)throw Error('Missing version');
   return {etag:r.ETag,list:validateFlash(JSON.parse(await r.Body!.transformToString()))};
  }catch(e){if((e as Error).name==='NoSuchKey')return {etag:null,list:[] as Flash[]};throw e;}
 }
 const {list,etag}=await read();
 if(process.argv.includes('--list')){console.log(JSON.stringify(list));return;}
 const input=JSON.parse(readFileSync(0,'utf8').replace(/^\uFEFF/,''));
 const old=list.find(x=>x.month===input.month);
 if(old?.final)throw Error('Already closed');
 if(old){
  if(!input.final||Object.keys(input).sort().join()!=='final,month')throw Error('Original estimate is immutable');
  old.final=input.final;
 }else{
  if(input.final!==undefined)throw Error('Missing estimate');
  list.push(input);
 }
 validateFlash(list);
 const body=JSON.stringify(list);
 const report=list.find(x=>x.month===input.month)!;
 const {min,max,profit,freight}=flashView(report);
 console.log({month:report.month,min,max,profit,freight});
 if(!process.argv.includes('--publish'))return;
 const fields={Bucket,ContentType:'application/json',Body:body,CacheControl:'private, no-store',ServerSideEncryption:'AES256' as const};
 await s3.send(new PutObjectCommand({...fields,Key:'knowledge/management-finance/history/flash-'+randomUUID()+'.json',IfNoneMatch:'*'}));
 await s3.send(new PutObjectCommand({...fields,Key:flashKey,...(etag?{IfMatch:etag}:{IfNoneMatch:'*'})}));
 if(JSON.stringify((await read()).list)!==body)throw Error('Readback mismatch');
 console.log('verified');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
