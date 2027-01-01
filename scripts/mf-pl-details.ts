// Reads the self-system snapshot only. Writes its private PL display supplement only.
import {readFileSync} from 'node:fs';
import {S3Client,GetObjectCommand,PutObjectCommand} from '@aws-sdk/client-s3';
import outputs from '../amplify_outputs.json';
import {detailsKey,checkedDetails,type Detail} from '../lib/finance/pl';
import {FINANCE_CURRENT} from '../lib/finance/persistence';
async function main(){
 const {bucket_name:Bucket,aws_region:region}=outputs.storage;
 const client=new S3Client({region});
 async function read(Key:string){
  const r=await client.send(new GetObjectCommand({Bucket,Key}));
  if(!r.ETag)throw Error('Missing ETag');
  return {data:JSON.parse(await r.Body!.transformToString()),etag:r.ETag};
 }
 const old=await read(detailsKey).catch(e=>{if(e.name!=='NoSuchKey')throw e;return {data:[],etag:''};});
 if(process.argv.includes('--list')){console.log(JSON.stringify(old.data));return;}
 const input:Detail[]=JSON.parse(readFileSync(0,'utf8').replace(/^\uFEFF/,''));
 if(!input.length||checkedDetails(input,(await read(FINANCE_CURRENT)).data.snapshot.ledger.months).length!==input.length)throw Error('PL totals mismatch');
 const merged=new Map<string,Detail>(old.data.map((x:Detail)=>[x.month,x]));
 for(const d of input)merged.set(d.month,d);
 const Body=JSON.stringify([...merged.values()]);
 console.log('Validated',input.map(d=>d.month));
 if(!process.argv.includes('--publish')||Body===JSON.stringify(old.data))return;
 await client.send(new PutObjectCommand({Bucket,Key:detailsKey,Body,ContentType:'application/json',ServerSideEncryption:'AES256',CacheControl:'private, no-store',...(old.etag?{IfMatch:old.etag}:{IfNoneMatch:'*'})}));
 if(JSON.stringify((await read(detailsKey)).data)!==Body)throw Error('Verification failed');
 console.log('Verified');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
