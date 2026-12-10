import {GetCommand,PutCommand,type TransactWriteCommandInput} from '@aws-sdk/lib-dynamodb';
import {receiptWake,parseDesktopWake,type DesktopWake} from './desktopWake';
import type {DesktopJob} from './desktopJobModel';
type WakeCommand=GetCommand|PutCommand;
type Db={send:(command:WakeCommand)=>Promise<{Item?:Record<string,unknown>}>};
export const wakePk=(id:string)=>'SALE_DESKTOP_WAKE#'+id;
export const WAKE_DIRECTORY='SALE_DESKTOP_WAKE_INDEX';
export const MAX_PENDING_WAKES=256;
/** Appended to the SAME receipt transaction: a crash cannot lose the wake. */
export function desktopWakeWrites(job:DesktopJob,table:string,now:number):NonNullable<TransactWriteCommandInput['TransactItems']>{
 const event=receiptWake(job,now);
 if(event)return [
  {Update:{TableName:table,Key:{pk:wakePk(job.id)},UpdateExpression:'SET #e=:e',ExpressionAttributeNames:{'#e':'event'},ExpressionAttributeValues:{':e':event}}},
  {Update:{TableName:table,Key:{pk:WAKE_DIRECTORY},UpdateExpression:'ADD jobIds :ids',ConditionExpression:'attribute_not_exists(jobIds) OR contains(jobIds,:id) OR size(jobIds)<:max',ExpressionAttributeValues:{':ids':new Set([job.id]),':id':job.id,':max':MAX_PENDING_WAKES}}},
 ];
 // Finished/attention receipts leave the directory in the same transaction.
 // Keep immutable wake rows for diagnosis; they cannot authorize dispatch.
 return ['COMPLETE','ATTENTION'].includes(job.state)?[{Update:{TableName:table,Key:{pk:WAKE_DIRECTORY},UpdateExpression:'DELETE jobIds :ids',ExpressionAttributeValues:{':ids':new Set([job.id])}}}]:[];
}
export function createDesktopWakeStore(db:Db,table:string,now=()=>Date.now()){
 const get=async(id:string)=>{
  if(!/^[a-f0-9]{64}$/.test(id))throw Error('DESKTOP_WAKE_INVALID');
  return (await db.send(new GetCommand({TableName:table,Key:{pk:wakePk(id)},ConsistentRead:true}))).Item;
 };
 return {get,
  async publish(id:string,publish:(event:DesktopWake)=>Promise<void>){
   const row=await get(id);if(!row)return;
   const event=parseDesktopWake(row.event);if(row.publishedKey===event.wakeKey)return;
   const receipt=(await db.send(new GetCommand({TableName:table,Key:{pk:'SALE_DESKTOP#'+id},ConsistentRead:true}))).Item as DesktopJob|undefined;
   const current=receipt&&receiptWake(receipt,now());
   if(!current||current.wakeKey!==event.wakeKey)return;
   await publish(event); // On error the durable row remains available on reconnect.
   try{await db.send(new PutCommand({TableName:table,Item:{...row,publishedKey:event.wakeKey},ConditionExpression:'#e.#k=:key',ExpressionAttributeNames:{'#e':'event','#k':'wakeKey'},ExpressionAttributeValues:{':key':event.wakeKey}}));}
   catch(e){if((e as Error).name!=='ConditionalCheckFailedException')throw e;}
  },
  async catchup(){
   const directory=(await db.send(new GetCommand({TableName:table,Key:{pk:WAKE_DIRECTORY},ConsistentRead:true}))).Item;
   const pending=directory?.jobIds;
   if(pending!==undefined&&!(pending instanceof Set))throw Error('DESKTOP_WAKE_DIRECTORY_INVALID');
   const ids=pending?[...pending] as unknown[]:[];
   if(ids.some(id=>typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id)))throw Error('DESKTOP_WAKE_DIRECTORY_INVALID');
   if(ids.length>MAX_PENDING_WAKES)return {events:[],truncated:true};
   const events:DesktopWake[]=[];
   // One bounded directory read plus exact reads. Never scan the workflow table.
   // A racing new receipt is already covered by the established subscription.
   for(const id of ids){const row=await get(id as string);if(row)events.push(parseDesktopWake(row.event));}
   return {events,truncated:false};
  },
 };
}
