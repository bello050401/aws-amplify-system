import {UpdateCommand,type DynamoDBDocumentClient} from '@aws-sdk/lib-dynamodb';
import {randomUUID} from 'node:crypto';
import {purchaseGmailReader} from './mailReader';

// No topic means not enabled. Scheduled polling remains a recovery path.
export async function renewGmailWatch(db:DynamoDBDocumentClient,table:string,topicName:string|undefined,mailbox:string|undefined,readerFactory:()=>Promise<Pick<Awaited<ReturnType<typeof purchaseGmailReader>>,'watch'>>=purchaseGmailReader){
 if(!topicName)return {disabled:true};
 if(!/^projects\/[a-z0-9-]+\/topics\/[A-Za-z][A-Za-z0-9._~+%-]*$/.test(topicName)||!mailbox)throw Error('GMAIL_WATCH_CONFIG');
 const owner=randomUUID(),now=Date.now(),key={id:'GMAIL_WATCH_STATUS'};
 try{await db.send(new UpdateCommand({TableName:table,Key:key,UpdateExpression:'SET ownerId=:owner,leaseUntil=:until',ConditionExpression:'(attribute_not_exists(leaseUntil) OR leaseUntil<:now) AND (attribute_not_exists(renewAfter) OR renewAfter<:now)',ExpressionAttributeValues:{':owner':owner,':until':now+210000,':now':now}}));}catch(e){if((e as Error).name==='ConditionalCheckFailedException')return {skipped:true};throw e;}
 try{
  const watch=await (await readerFactory()).watch(topicName,mailbox);
  // This history ID is diagnostic only. Never jump the purchase-import cursor.
  await db.send(new UpdateCommand({TableName:table,Key:key,UpdateExpression:'SET renewedAt=:now,renewAfter=:next,expiration=:expiration,watchHistoryId=:history,leaseUntil=:zero',ConditionExpression:'ownerId=:owner',ExpressionAttributeValues:{':owner':owner,':now':new Date(now).toISOString(),':next':Math.min(now+86400000,Number(watch.expiration)-3600000),':expiration':watch.expiration,':history':watch.historyId,':zero':0}}));
  return {renewed:true};
 }catch(e){await db.send(new UpdateCommand({TableName:table,Key:key,UpdateExpression:'SET leaseUntil=:zero',ConditionExpression:'ownerId=:owner',ExpressionAttributeValues:{':owner':owner,':zero':0}}));throw e;}
}
