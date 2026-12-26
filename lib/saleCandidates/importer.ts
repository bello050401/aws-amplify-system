import {GetCommand,PutCommand,UpdateCommand,type DynamoDBDocumentClient} from '@aws-sdk/lib-dynamodb';
import {randomUUID} from 'node:crypto';
import {purchaseGmailReader} from './mailReader';
import {parsePurchaseMail,PURCHASE_QUERY,PURCHASE_QUERY_VERSION} from './mailParser';
import {createCandidateStore} from './storeCore';
// This process has no inventory access and cannot send or alter Gmail messages.
export async function importPurchases(db:DynamoDBDocumentClient,table:string,readerFactory:()=>Promise<Pick<Awaited<ReturnType<typeof purchaseGmailReader>>,'list'|'read'>>=purchaseGmailReader,options:{recentOnly?:boolean;eventDriven?:boolean;historyId?:string;slowRecovery?:boolean}={}):Promise<{ok:boolean;busy?:boolean;skipped?:boolean;complete?:boolean;created?:number;updated?:number;checked?:number;changedIds?:string[];code?:string}>{
 const owner=randomUUID(),now=Date.now();
 try{await db.send(new UpdateCommand({TableName:table,Key:{id:'IMPORT_LOCK'},UpdateExpression:'SET ownerId=:owner,expiresAt=:expires',ConditionExpression:'attribute_not_exists(expiresAt) OR expiresAt<:now',ExpressionAttributeValues:{':owner':owner,':expires':now+210000,':now':now}}));}catch(e){if((e as Error).name==='ConditionalCheckFailedException')return {ok:true,busy:true};throw e;}
 // Read the cursor only while owning the lease: a waiting invocation must not
 // overwrite a newer pagination checkpoint with its pre-lock snapshot.
 try{
 const statusId=options.recentOnly?'RECENT_SALE_MAIL_STATUS':'IMPORT_STATUS';
 const state=await db.send(new GetCommand({TableName:table,Key:{id:statusId},ConsistentRead:true}));
 const completedAge=now-Date.parse(state.Item?.lastCompletedAt);
 if(!options.recentOnly&&options.slowRecovery&&!options.eventDriven&&!state.Item?.error&&!state.Item?.scanQuery&&state.Item?.queryVersion===PURCHASE_QUERY_VERSION&&completedAge>=0&&completedAge<1800000)return {ok:true,skipped:true};
 if(!options.recentOnly&&!options.eventDriven&&state.Item?.lastAttemptAt&&now-Date.parse(state.Item.lastAttemptAt)<240000)return {ok:true,skipped:true};
 const compatible=state.Item?.queryVersion===PURCHASE_QUERY_VERSION;
 let created=0,updated=0,checked=0,nextPage:string|undefined=compatible?state.Item?.nextPage:undefined;
 let pendingIds:string[]=compatible?(state.Item?.pendingIds||[]):[],complete=false;
 const resumed=!!(pendingIds.length||nextPage);
 const scanEventHistoryId=resumed?state.Item?.scanEventHistoryId:options.historyId;
 const scanAfter=options.recentOnly?now-15*60000:Math.min(now-7*86400000,state.Item?.lastCompletedAt?Date.parse(state.Item.lastCompletedAt)-86400000:now);
 const changedIds=new Set<string>();
 const scanQuery=compatible&&state.Item?.scanQuery||PURCHASE_QUERY.replace('newer_than:7d','after:'+Math.floor(scanAfter/1000));
 try{
  const reader=await readerFactory(),store=createCandidateStore(db,table);
  // Resume a bounded walk instead of repeatedly fetching only the newest 50.
  do{
   if(!pendingIds.length){const page=await reader.list(scanQuery,nextPage);pendingIds=(page.messages||[]).map((m:{id:string})=>m.id);nextPage=page.nextPageToken;}
   while(pendingIds.length&&Date.now()-now<25000){
    const id=pendingIds[0],key='MAIL:v'+PURCHASE_QUERY_VERSION+':'+id;const previous=await db.send(new GetCommand({TableName:table,Key:{id:key},ConsistentRead:true}));
    if(!previous.Item){
     const mail=await reader.read(id),parsed=parsePurchaseMail(mail);
     // Durable wake precedes the mail receipt. A crash/retry may repeat this
     // harmless API hint, but cannot lose a recognized, authenticated BASE sale.
     if(mail.authenticatedBaseSender&&parsed.some(c=>c.channel==='BASE'))await db.send(new UpdateCommand({TableName:table,Key:{id:'BASE_MAIL_WAKE'},UpdateExpression:'SET revision=:revision,requestedAt=:now',ExpressionAttributeValues:{':revision':id,':now':new Date().toISOString()}}));
     // BASE is read from its official orders API; never create a second email-derived order.
     for(const candidate of parsed){
      if(candidate.channel==='MERCARI'){const result=await store.receiveMercari(candidate);if(result!=='unchanged')changedIds.add(candidate.id);if(result==='created')created++;if(result==='updated')updated++;}
      if(candidate.channel==='YAHOO'){const result=await store.receiveYahoo(candidate);if(result!=='unchanged')changedIds.add(candidate.id);if(result==='created')created++;if(result==='updated')updated++;}
     }
     await db.send(new PutCommand({TableName:table,Item:{id:key,checkedAt:new Date().toISOString(),ttl:Math.floor(Date.now()/1000)+30*86400}}));checked++;
    }
    pendingIds.shift();
   }
   if(!pendingIds.length&&!nextPage){complete=true;break;}
  }while(Date.now()-now<25000);
  await db.send(new PutCommand({TableName:table,Item:{id:statusId,queryVersion:PURCHASE_QUERY_VERSION,lastAttemptAt:new Date().toISOString(),lastSuccessAt:new Date().toISOString(),lastCompletedAt:complete?new Date().toISOString():state.Item?.lastCompletedAt||null,created,updated,checked,...(!complete?{pendingIds,scanQuery,scanEventHistoryId,...(nextPage?{nextPage}:{})}:{})}}));
  // A newer notification may concern mail before an older scan's page boundary.
  // Finish that checkpoint, then require a fresh walk before acknowledging it.
  return {ok:true,created,updated,checked,...(changedIds.size?{changedIds:[...changedIds].slice(0,20)}:{}),complete:complete&&(!options.eventDriven||scanEventHistoryId===options.historyId)};
 }catch(e){
  const code=/^GMAIL_/.test((e as Error).message)?(e as Error).message:'IMPORT_FAILED';
  await db.send(new PutCommand({TableName:table,Item:{id:statusId,queryVersion:PURCHASE_QUERY_VERSION,lastAttemptAt:new Date().toISOString(),lastCompletedAt:state.Item?.lastCompletedAt||null,pendingIds,scanQuery,scanEventHistoryId,...(nextPage?{nextPage}:{}),lastSuccessAt:state.Item?.lastSuccessAt||null,error:code}}));
  return {ok:false,code,created,updated,changedIds:[...changedIds].slice(0,20)};
 }
 }finally{await db.send(new UpdateCommand({TableName:table,Key:{id:'IMPORT_LOCK'},UpdateExpression:'SET expiresAt=:zero',ConditionExpression:'ownerId=:owner',ExpressionAttributeValues:{':zero':0,':owner':owner}}));}
}
