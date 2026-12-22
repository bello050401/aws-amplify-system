import { gmailRetryDelay, gmailRateLimitError } from './gmailRetry';
import {createHash} from 'node:crypto';
import {SecretsManagerClient,GetSecretValueCommand} from '@aws-sdk/client-secrets-manager';
import type {PurchaseMail} from './mailParser';
import {yahooSenderAuthenticated,mercariSenderAuthenticated,baseSenderAuthenticated} from './mailAuthentication';
type Part={mimeType?:string;body?:{data?:string};headers?:{name:string;value:string}[];parts?:Part[]};
export function gmailResponseError(status:number,body:unknown){const e=body as {error?:{errors?:{reason?:string}[]}};if(status===429||e?.error?.errors?.some(x=>/rateLimit|quota/i.test(x.reason||'')))return 'GMAIL_RATE_LIMIT';return status===401||status===403?'GMAIL_AUTH_REQUIRED':'GMAIL_UNAVAILABLE';}
export async function purchaseGmailReader(options:{deadline?:number; deferRateLimit?:boolean}={}){
 const timeout=()=>{const remaining=options.deadline===undefined?15000:Math.min(15000,options.deadline-Date.now());if(remaining<=0)throw Error('GMAIL_READ_BUDGET');return AbortSignal.timeout(remaining);};
 const boundedFetch:typeof fetch=async(input,init)=>{try{return await fetch(input,init);}catch(error){if(options.deadline!==undefined&&Date.now()>=options.deadline)throw Error('GMAIL_READ_BUDGET');throw error;}};
 const s=await new SecretsManagerClient({region:process.env.AWS_REGION||'us-west-2'}).send(new GetSecretValueCommand({SecretId:'bello/gmail-oauth'}),options.deadline===undefined?undefined:{abortSignal:timeout()});
 const c=JSON.parse(s.SecretString||'{}');if(!c.configured||!c.refreshToken)throw Error('GMAIL_NOT_CONFIGURED');
 const t=await boundedFetch('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',signal:timeout(),headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:c.clientId,client_secret:c.clientSecret,refresh_token:c.refreshToken,grant_type:'refresh_token'})});
 if(!t.ok)throw Error('GMAIL_AUTH_REQUIRED');const token=await t.json();if(!token.access_token)throw Error('GMAIL_AUTH_REQUIRED');
 let lastRead=0;
 const get=async(path:string)=>{for(let attempt=0;attempt<3;attempt++){const delay=500-(Date.now()-lastRead);if(delay>0)await new Promise(resolve=>setTimeout(resolve,delay));lastRead=Date.now();const r=await boundedFetch('https://gmail.googleapis.com/gmail/v1/users/me'+path,{redirect:'error',signal:timeout(),headers:{Authorization:'Bearer '+token.access_token}});const body=await r.json();if(r.ok)return body;const code=gmailResponseError(r.status,body);if(code==='GMAIL_RATE_LIMIT'){const retry=gmailRetryDelay(r.headers.get('retry-after'));if(options.deferRateLimit||attempt===2||retry>5000)throw gmailRateLimitError(retry);await new Promise(resolve=>setTimeout(resolve,retry));continue;}throw Error(code);}throw Error('GMAIL_UNAVAILABLE');};
 return {
  cacheNamespace:createHash('sha256').update(JSON.stringify([c.clientId,c.refreshToken])).digest('hex'),
  watch:async(topicName:string,mailbox:string)=>{
   const profile=await get('/profile');if(profile.emailAddress?.toLowerCase()!==mailbox.toLowerCase())throw Error('GMAIL_MAILBOX_MISMATCH');
   const r=await boundedFetch('https://gmail.googleapis.com/gmail/v1/users/me/watch',{method:'POST',redirect:'error',signal:timeout(),headers:{Authorization:'Bearer '+token.access_token,'Content-Type':'application/json'},body:JSON.stringify({topicName})});
   const body=await r.json();if(!r.ok)throw Error(gmailResponseError(r.status,body));
   if(!/^\d+$/.test(body.historyId)||!/^\d+$/.test(body.expiration)||Number(body.expiration)<=Date.now())throw Error('GMAIL_WATCH_INVALID');
   return {historyId:String(body.historyId),expiration:String(body.expiration)};
  },
  list:async(query:string,page?:string)=>get('/messages?'+new URLSearchParams({q:query,maxResults:'50',...(page?{pageToken:page}:{})})),
  read:async(id:string):Promise<PurchaseMail>=>{
   if(!/^[a-zA-Z0-9_-]+$/.test(id))throw Error('INVALID_ID');
   const m=await get('/messages/'+id+'?format=full');const text:string[]=[],html:string[]=[];
   const visit=(p:Part)=>{if(p.body?.data&&p.mimeType==='text/plain')text.push(Buffer.from(p.body.data,'base64url').toString('utf8'));if(p.body?.data&&p.mimeType==='text/html')html.push(Buffer.from(p.body.data,'base64url').toString('utf8'));p.parts?.forEach(visit);};if(m.payload)visit(m.payload);
   const h=(key:string)=>(m.payload?.headers as Part['headers'])?.find(v=>v.name.toLowerCase()===key)?.value||'';
   return {gmailId:id,from:h('from'),subject:h('subject'),receivedAt:new Date(Number(m.internalDate)).toISOString(),text:text.join('\n'),html:html.join('\n'),authenticatedYahooSender:yahooSenderAuthenticated(m.payload?.headers||[]),authenticatedMercariSender:mercariSenderAuthenticated(m.payload?.headers||[]),authenticatedBaseSender:baseSenderAuthenticated(m.payload?.headers||[])};
  }
 };
}
