import {LambdaClient,InvokeCommand} from '@aws-sdk/client-lambda';
import {candidateConfig} from '@/lib/saleCandidates/store';
import {parseGmailPush,verifyGmailPushToken,gmailPushImported,gmailPushRejectionReason} from '@/lib/saleCandidates/gmailPush';
export const dynamic='force-dynamic';
export const maxDuration=180;
export async function POST(request:Request){
 const audience=process.env.GMAIL_PUSH_AUDIENCE,serviceAccount=process.env.GMAIL_PUSH_SERVICE_ACCOUNT,subscription=process.env.GMAIL_PUSH_SUBSCRIPTION,mailbox=process.env.GMAIL_PUSH_MAILBOX;
 const reply=(status:number)=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
 if(!audience||!serviceAccount||!subscription||!mailbox)return reply(503);
 const config={audience,serviceAccount,subscription,mailbox},bearer=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_.-]+)$/)?.[1];
 if(!bearer)return reply(401);
 try{await verifyGmailPushToken(bearer,config);}catch{return reply(401);}
 const reject=(reason:string,status=400)=>{console.warn(JSON.stringify({event:'GMAIL_PUSH_REJECTED',reason}));return reply(status);};
 let historyId:string;
 try{
  if(Number(request.headers.get('content-length')||0)>8192)return reject('PUSH_BODY_LIMIT',413);
  const reader=request.body?.getReader();if(!reader)return reject('PUSH_BODY_MISSING');
  const chunks:Uint8Array[]=[];let size=0;
  try{while(true){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>8192){await reader.cancel();return reject('PUSH_BODY_LIMIT',413);}chunks.push(part.value);}}finally{reader.releaseLock();}
  let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw Error('PUSH_BODY_JSON');}
  historyId=parseGmailPush(body,config).historyId;
 }catch(error){return reject(gmailPushRejectionReason(error));}
 try{
  const r=await new LambdaClient({region:process.env.AWS_REGION||'us-west-2',maxAttempts:1}).send(new InvokeCommand({FunctionName:candidateConfig().functionName,InvocationType:'RequestResponse',Payload:Buffer.from(JSON.stringify({source:'gmail-push',historyId}))}),{abortSignal:AbortSignal.timeout(170000)});
  if(r.FunctionError||!r.Payload)return reply(503);
  return reply(gmailPushImported(JSON.parse(Buffer.from(r.Payload).toString()))?204:503);
 }catch{return reply(503);}
}
