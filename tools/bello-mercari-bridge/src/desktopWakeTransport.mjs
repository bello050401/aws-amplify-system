import {SignatureV4} from '@smithy/signature-v4';
import {Sha256} from '@aws-crypto/sha256-js';
import {parseDesktopWake} from '../../../lib/saleCandidates/desktopWake.ts';
export const WAKE_SUBSCRIPTION='subscription DesktopWake { onDesktopWake { jobId candidateId snapshot windowStart windowEnd wakeKey } }';

/** AppSync GraphQL graphql-ws protocol; SigV4 both /graphql/connect and the
 * subscription document. No local listener/socket server or inbound endpoint. */
export function createIamDesktopTransport({endpoint,region,credentials,WebSocketImpl=globalThis.WebSocket,timeoutMs=15000}){
 const url=new URL(endpoint);
 if(url.protocol!=='https:'||url.pathname!=='/graphql'||url.search||url.hash||url.username||url.password||!url.hostname.endsWith(`.appsync-api.${region}.amazonaws.com`))throw Error('DESKTOP_WAKE_ENDPOINT_INVALID');
 const signer=new SignatureV4({service:'appsync',region,credentials,sha256:Sha256});
 const auth=async(path,body)=>{
  const signed=await signer.sign({method:'POST',protocol:'https:',hostname:url.hostname,path,headers:{host:url.host,'content-type':'application/json','content-encoding':'amz-1.0'},body});
  const headers={...signed.headers,Authorization:signed.headers.authorization};delete headers.authorization;return headers;
 };
 return {async subscribe(onEvent){
  const connectAuth=await auth('/graphql/connect','{}');
  const socketUrl=new URL(endpoint);socketUrl.protocol='wss:';socketUrl.hostname=socketUrl.hostname.replace('.appsync-api.','.appsync-realtime-api.');
  const ws=new WebSocketImpl(socketUrl.toString(),['graphql-ws','header-'+Buffer.from(JSON.stringify(connectAuth)).toString('base64url')]);
  let active=false,stopping=false,settled=false,watchdog,resolveClosed;
  const closed=new Promise(resolve=>{resolveClosed=resolve;});
  let keepAliveMs=300000;
  return new Promise((resolve,reject)=>{
   const fail=()=>{
    clearTimeout(watchdog);active=false;
    if(!settled){settled=true;reject(Error('DESKTOP_WAKE_SUBSCRIPTION_FAILED'));}
    resolveClosed({status:stopping?'CLOSED':'DISCONNECTED'});ws.close();
   };
   const watch=ms=>{clearTimeout(watchdog);watchdog=setTimeout(fail,ms);};
   watch(timeoutMs);
   ws.addEventListener('open',()=>ws.send(JSON.stringify({type:'connection_init'})));
   ws.addEventListener('error',fail);
   ws.addEventListener('close',()=>{clearTimeout(watchdog);active=false;if(!settled){settled=true;reject(Error('DESKTOP_WAKE_SUBSCRIPTION_FAILED'));}resolveClosed({status:stopping?'CLOSED':'DISCONNECTED'});});
   ws.addEventListener('message',async message=>{
    try{
     if(typeof message.data!=='string'||message.data.length>8192)throw Error('DESKTOP_WAKE_FRAME_INVALID');
     const m=JSON.parse(message.data);
     if(m.type==='connection_ack'){
      if(active||settled)throw Error('DESKTOP_WAKE_FRAME_INVALID');
      const timeout=m.payload?.connectionTimeoutMs;
      if(Number.isFinite(timeout)&&timeout>=1000&&timeout<=300000)keepAliveMs=timeout;
      const data=JSON.stringify({query:WAKE_SUBSCRIPTION,variables:{}});
      const authorization=await auth('/graphql',data);
      ws.send(JSON.stringify({id:'desktop-wake',type:'start',payload:{data,extensions:{authorization}}}));watch(timeoutMs);
     }else if(m.type==='start_ack'&&m.id==='desktop-wake'){
      if(settled)throw Error('DESKTOP_WAKE_FRAME_INVALID');active=true;settled=true;watch(keepAliveMs);
      resolve({closed,async close(){stopping=true;clearTimeout(watchdog);active=false;ws.close();resolveClosed({status:'CLOSED'});}});
     }else if(m.type==='ka'){watch(active?keepAliveMs:timeoutMs);}
     else if(m.type==='data'&&m.id==='desktop-wake'&&active){
      if(m.payload?.errors?.length)throw Error('DESKTOP_WAKE_FRAME_INVALID');
      onEvent(parseDesktopWake(m.payload?.data?.onDesktopWake));
     }else throw Error('DESKTOP_WAKE_FRAME_INVALID');
    }catch{fail();}
   });
  });
 }};
}
