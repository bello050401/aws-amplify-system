import {JwtVerifier} from 'aws-jwt-verify';

export type GmailPushConfig={audience:string;serviceAccount:string;subscription:string;mailbox:string};
const verifiers=new Map<string,ReturnType<typeof JwtVerifier.create>>();
export function gmailPushVerifier(config:GmailPushConfig){
 let verifier=verifiers.get(config.audience);
 if(!verifier){verifier=JwtVerifier.create({issuer:'https://accounts.google.com',audience:config.audience,jwksUri:'https://www.googleapis.com/oauth2/v3/certs'});verifiers.set(config.audience,verifier);}
 return verifier;
}
export async function verifyGmailPushToken(token:string,config:GmailPushConfig){
 const claims=await gmailPushVerifier(config).verify(token);
 if(claims.email!==config.serviceAccount||claims.email_verified!==true)throw Error('PUSH_IDENTITY');
}
const REJECTION_REASONS=new Set(['PUSH_FORMAT','PUSH_SUBSCRIPTION','PUSH_MESSAGE_ID','PUSH_DATA_ENCODING','PUSH_DATA_JSON','PUSH_MAILBOX','PUSH_HISTORY_ID','PUSH_BODY_JSON','PUSH_BODY_MISSING','PUSH_BODY_LIMIT']);
/** Log only fixed reason codes; never payloads, mailbox addresses or tokens. */
export function gmailPushRejectionReason(error:unknown){
 return error instanceof Error&&REJECTION_REASONS.has(error.message)?error.message:'PUSH_FORMAT';
}
function historyIdString(value:unknown):string{
 if(typeof value==='number'){
  if(!Number.isSafeInteger(value)||value<=0)throw Error('PUSH_HISTORY_ID');
  return String(value);
 }
 if(typeof value!=='string'||!/^\d{1,32}$/.test(value))throw Error('PUSH_HISTORY_ID');
 const canonical=value.replace(/^0+/,'');if(!canonical)throw Error('PUSH_HISTORY_ID');return canonical;
}

/** A notification is a wake hint, never an authoritative import checkpoint. */
export function parseGmailPush(body:unknown,config:GmailPushConfig){
 const b=body as {subscription?:string;message?:{data?:unknown;messageId?:unknown;message_id?:unknown}};
 if(!b||typeof b!=='object'||!b.message||typeof b.message!=='object')throw Error('PUSH_FORMAT');
 if(b.subscription!==config.subscription)throw Error('PUSH_SUBSCRIPTION');
 const messageId=b.message.messageId??b.message.message_id;
 if(typeof messageId!=='string'||!messageId||messageId.length>256||b.message.messageId!==undefined&&b.message.message_id!==undefined&&b.message.messageId!==b.message.message_id)throw Error('PUSH_MESSAGE_ID');
 const data=b.message.data;
 if(typeof data!=='string'||data.length>4096||!/^[A-Za-z0-9+/_-]+={0,2}$/.test(data)||data.replace(/=+$/,'').length%4===1)throw Error('PUSH_DATA_ENCODING');
 const decoded=Buffer.from(data,'base64');
 if(decoded.toString('base64').replace(/=+$/,'')!==data.replace(/-/g,'+').replace(/_/g,'/').replace(/=+$/,''))throw Error('PUSH_DATA_ENCODING');
 let value;try{value=JSON.parse(decoded.toString('utf8'));}catch{throw Error('PUSH_DATA_JSON');}
 if(value?.emailAddress!==config.mailbox)throw Error('PUSH_MAILBOX');
 return {messageId,historyId:historyIdString(value.historyId)};
}
export function gmailPushImported(value:Record<string,unknown>){
 const base=value.base as Record<string,unknown>|undefined;
 return value.ok===true&&value.complete===true&&!value.busy&&!value.skipped&&(!base||base.ok===true&&!base.busy&&!base.more&&!base.skipped);
}
