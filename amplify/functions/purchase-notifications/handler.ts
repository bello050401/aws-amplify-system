import {DynamoDBClient} from '@aws-sdk/client-dynamodb';
import {DynamoDBDocumentClient,GetCommand,UpdateCommand} from '@aws-sdk/lib-dynamodb';
import {importPurchases} from '../../../lib/saleCandidates/importer';
import {importBaseOrdersCore} from '../../../lib/saleCandidates/baseImportCore';
import {baseAccessToken} from '../../../lib/base/tokenStore';
import {SecretsManagerClient,GetSecretValueCommand} from '@aws-sdk/client-secrets-manager';
import {LambdaClient,InvokeCommand} from '@aws-sdk/client-lambda';
import {renewGmailWatch} from '../../../lib/saleCandidates/gmailWatch';
import {gmailPushImported} from '../../../lib/saleCandidates/gmailPush';
import {gmailPushAlreadyCovered,recordGmailPushSuccess} from '../../../lib/saleCandidates/gmailPushStatus';
const db=DynamoDBDocumentClient.from(new DynamoDBClient({}),{marshallOptions:{removeUndefinedValues:true}});
export async function handler(event?:{source?:string;historyId?:string}){
 const table=process.env.SALE_CANDIDATES_TABLE!;
 const recentOnly=event?.source==='mail-minute';
 const baseOnly=event?.source==='base-minute';
 const push=event?.source==='gmail-push';
 if(push&&event?.historyId&&await gmailPushAlreadyCovered(db,table,event.historyId))return {ok:true,complete:true,duplicate:true};
 if(!push&&!baseOnly&&!recentOnly)try{await renewGmailWatch(db,table,process.env.GMAIL_WATCH_TOPIC,process.env.GMAIL_PUSH_MAILBOX);}catch{console.warn('GMAIL_WATCH_RENEW_FAILED');}
 const status=!push&&event?.source==='aws.events'&&process.env.GMAIL_WATCH_TOPIC
  ?(await db.send(new GetCommand({TableName:table,Key:{id:'GMAIL_PUSH_STATUS'},ConsistentRead:true}))).Item:undefined;
 const deliveryAge=Date.now()-Date.parse(status?.lastSuccessfulPushAt);
 const slowRecovery=deliveryAge>=0&&deliveryAge<86400000;
 const mail=baseOnly?{ok:true,skipped:true,created:0,updated:0}:await importPurchases(db,table,undefined,{recentOnly,eventDriven:push,historyId:event?.historyId,slowRecovery});
 const wake=(await db.send(new GetCommand({TableName:table,Key:{id:'BASE_MAIL_WAKE'},ConsistentRead:true}))).Item;
 const pending=!!wake?.revision&&wake.revision!==wake.handledRevision;
 const base=(!push&&!recentOnly)||pending?await importBaseOrdersCore(db,table,()=>baseAccessToken(db,process.env.BASE_OAUTH_TOKEN_TABLE_NAME!,async()=>{
  const result=await new SecretsManagerClient({}).send(new GetSecretValueCommand({SecretId:'bello/base-app-credentials'}));
  const p=JSON.parse(result.SecretString??'{}');return p.configured&&p.clientId&&p.clientSecret?{clientId:p.clientId,clientSecret:p.clientSecret}:null;
 }),fetch,{eventDriven:pending}):undefined;
 if(pending&&base?.ok&&!base.busy&&!base.more&&base.scanEnd&&Date.parse(base.scanEnd.replace(' ','T')+'+09:00')>=Math.floor(Date.parse(wake!.requestedAt)/1000)*1000){
  try{await db.send(new UpdateCommand({TableName:table,Key:{id:'BASE_MAIL_WAKE'},UpdateExpression:'SET handledRevision=:revision',ConditionExpression:'revision=:revision',ExpressionAttributeValues:{':revision':wake!.revision}}));}catch(e){if((e as Error).name!=='ConditionalCheckFailedException')throw e;}
 }else if(pending&&base?.ok&&!base.busy&&!base.more){base.more=true;}
 // Import receipts are durable before waking either consumer. A failed payment
 // wake must not prevent delisting; their schedules recover a lost invocation.
 const changed=('created' in mail?mail.created||0:0)+('updated' in mail?mail.updated||0:0)+(base?.created||0)>0;
 const ids='changedIds' in mail&&Array.isArray(mail.changedIds)?mail.changedIds:[];
 const wakes=await Promise.allSettled((changed?[
  process.env.YAHOO_PAYMENT_FUNCTION,
  process.env.SALE_AUTOMATION_FUNCTION,
 ]:[]).map(async functionName=>{
  if(!functionName)return;
  await new LambdaClient({maxAttempts:1}).send(new InvokeCommand({FunctionName:functionName,InvocationType:'Event',...(functionName===process.env.SALE_AUTOMATION_FUNCTION&&ids.length?{Payload:new TextEncoder().encode(JSON.stringify({mode:'NEW_MAIL',ids}))}:{})}),{abortSignal:AbortSignal.timeout(1200)});
 }));
 for(const [index,result] of wakes.entries())if(result.status==='rejected')console.warn(index===0?'YAHOO_PAYMENT_SCHEDULED_FALLBACK':'SALE_AUTOMATION_SCHEDULED_FALLBACK');
 const result={...mail,base};
 if(push&&event?.historyId&&gmailPushImported(result))await recordGmailPushSuccess(db,table,event.historyId);
 return result;
}
