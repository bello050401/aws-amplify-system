import {GetCommand,UpdateCommand,type DynamoDBDocumentClient} from '@aws-sdk/lib-dynamodb';
const key={id:'GMAIL_PUSH_STATUS'};
function ordered(historyId:string){if(!/^\d{1,32}$/.test(historyId))throw Error('PUSH_HISTORY_ID');return historyId.padStart(32,'0');}
export async function gmailPushAlreadyCovered(db:DynamoDBDocumentClient,table:string,historyId:string){
 const history=ordered(historyId),row=(await db.send(new GetCommand({TableName:table,Key:key,ConsistentRead:true}))).Item;
 return typeof row?.acknowledgedHistory==='string'&&row.acknowledgedHistory>=history;
}
/** Called only after the complete mail pass AND any required BASE API pass. */
export async function recordGmailPushSuccess(db:DynamoDBDocumentClient,table:string,historyId:string){
 try{await db.send(new UpdateCommand({TableName:table,Key:key,UpdateExpression:'SET acknowledgedHistory=:history,lastSuccessfulPushAt=:now,historyId=:id',ConditionExpression:'attribute_not_exists(acknowledgedHistory) OR acknowledgedHistory<:history',ExpressionAttributeValues:{':history':ordered(historyId),':now':new Date().toISOString(),':id':historyId}}));}catch(e){if((e as Error).name!=='ConditionalCheckFailedException')throw e;}
}
