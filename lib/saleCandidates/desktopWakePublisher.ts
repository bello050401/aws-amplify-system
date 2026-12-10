import {DynamoDBClient} from '@aws-sdk/client-dynamodb';
import {SignatureV4} from '@smithy/signature-v4';
import {Sha256} from '@aws-crypto/sha256-js';
import {parseDesktopWake,type DesktopWake} from './desktopWake';
export const DESKTOP_WAKE_SELECTION='jobId candidateId snapshot windowStart windowEnd wakeKey';
export const DESKTOP_WAKE_MUTATION=`mutation PublishDesktopWake($jobId:String!,$candidateId:String!,$snapshot:String!,$windowStart:Float!,$windowEnd:Float!,$wakeKey:String!){publishDesktopWake(jobId:$jobId,candidateId:$candidateId,snapshot:$snapshot,windowStart:$windowStart,windowEnd:$windowEnd,wakeKey:$wakeKey){${DESKTOP_WAKE_SELECTION}}}`;
/** SigV4 only. No API key, Cognito impersonation, or auth fallback. */
export function createDesktopWakePublisher(endpoint:string,region:string,credentials=new DynamoDBClient({region}).config.credentials,send:typeof fetch=fetch){
 const url=new URL(endpoint);
 if(url.protocol!=='https:'||url.pathname!=='/graphql'||url.search||url.hash||!url.hostname.endsWith(`.appsync-api.${region}.amazonaws.com`))throw Error('DESKTOP_WAKE_ENDPOINT_INVALID');
 const signer=new SignatureV4({service:'appsync',region,credentials,sha256:Sha256});
 return async(event:DesktopWake)=>{
  const body=JSON.stringify({query:DESKTOP_WAKE_MUTATION,variables:parseDesktopWake(event)});
  const signed=await signer.sign({method:'POST',protocol:url.protocol,hostname:url.hostname,path:url.pathname,headers:{host:url.host,'content-type':'application/json'},body});
  const response=await send(url,{method:'POST',headers:signed.headers,body,redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('DESKTOP_WAKE_PUBLISH_FAILED');
  const result=await response.json();
  if(result.errors?.length||result.data?.publishDesktopWake?.wakeKey!==event.wakeKey)throw Error('DESKTOP_WAKE_PUBLISH_UNCONFIRMED');
 };
}
