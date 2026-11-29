import {DynamoDBClient} from '@aws-sdk/client-dynamodb';
import {DynamoDBDocumentClient} from '@aws-sdk/lib-dynamodb';
import {importPurchases} from '../../../lib/saleCandidates/importer';
import {importBaseOrdersCore} from '../../../lib/saleCandidates/baseImportCore';
import {baseAccessToken} from '../../../lib/base/tokenStore';
import {SecretsManagerClient,GetSecretValueCommand} from '@aws-sdk/client-secrets-manager';
import {LambdaClient,InvokeCommand} from '@aws-sdk/client-lambda';
const db=DynamoDBDocumentClient.from(new DynamoDBClient({}),{marshallOptions:{removeUndefinedValues:true}});
export async function handler(){
 const table=process.env.SALE_CANDIDATES_TABLE!;
 const base=await importBaseOrdersCore(db,table,()=>baseAccessToken(db,process.env.BASE_OAUTH_TOKEN_TABLE_NAME!,async()=>{
  const result=await new SecretsManagerClient({}).send(new GetSecretValueCommand({SecretId:'bello/base-app-credentials'}));
  const p=JSON.parse(result.SecretString??'{}');return p.configured&&p.clientId&&p.clientSecret?{clientId:p.clientId,clientSecret:p.clientSecret}:null;
 }));
 const mail=await importPurchases(db,table);
 // Import receipts are durable before waking either consumer. A failed payment
 // wake must not prevent delisting; their schedules recover a lost invocation.
 const wakes=await Promise.allSettled([
  process.env.YAHOO_PAYMENT_FUNCTION,
  process.env.SALE_AUTOMATION_FUNCTION,
 ].map(async functionName=>{
  if(!functionName)return;
  await new LambdaClient({maxAttempts:1}).send(new InvokeCommand({FunctionName:functionName,InvocationType:'Event'}),{abortSignal:AbortSignal.timeout(1200)});
 }));
 for(const [index,result] of wakes.entries())if(result.status==='rejected')console.warn(index===0?'YAHOO_PAYMENT_SCHEDULED_FALLBACK':'SALE_AUTOMATION_SCHEDULED_FALLBACK');
 return {...mail,base};
}
