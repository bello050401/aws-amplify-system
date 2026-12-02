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

/** A notification is a wake hint, never an authoritative import checkpoint. */
export function parseGmailPush(body:unknown,config:GmailPushConfig){
 const b=body as {subscription?:string;message?:{data?:unknown;messageId?:unknown}};
 if(b?.subscription!==config.subscription||typeof b.message?.messageId!=='string'||!b.message.messageId||typeof b.message.data!=='string'||b.message.data.length>4096||!/^[A-Za-z0-9+/_-]+={0,2}$/.test(b.message.data))throw Error('PUSH_FORMAT');
 const value=JSON.parse(Buffer.from(b.message.data,'base64').toString('utf8'));
 if(value?.emailAddress!==config.mailbox||typeof value.historyId!=='string'||!/^\d{1,32}$/.test(value.historyId))throw Error('PUSH_MAILBOX');
 return {messageId:b.message.messageId,historyId:value.historyId};
}
export function gmailPushImported(value:Record<string,unknown>){
 const base=value.base as Record<string,unknown>|undefined;
 return value.ok===true&&value.complete===true&&!value.busy&&!value.skipped&&(!base||base.ok===true&&!base.busy&&!base.more&&!base.skipped);
}
