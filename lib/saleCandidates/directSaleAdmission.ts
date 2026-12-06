import {GetCommand,type DynamoDBDocumentClient} from '@aws-sdk/lib-dynamodb';
import type {InventoryTransaction} from '../inventory/categoryPersistenceCore';
import {SoldOutError} from '../inventory/soldOutInput';
import {desktopJobId} from './desktopJobModel';
import {adjustmentKey} from '../listing/econveni/saleAdjustmentCore';

// DynamoDB receipts combine several existing schema versions; validate fields before admitting a sale.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row=Record<string,any>;
const blocked=()=>new SoldOutError('CONFLICT','前の取引で販売先の変更中、または結果が未確認です。処理結果を確認してから新しい売却を登録してください。');
/** Local evidence only. The old sale, its lock and its EC receipts are never changed. */
export function createDirectSaleAdmission(db:DynamoDBDocumentClient,candidateTable:string,workflowTable:string,currentCandidateId?:string){
 const get=async(table:string,key:Row)=>(await db.send(new GetCommand({TableName:table,Key:key,ConsistentRead:true}))).Item;
 return async(source:Row):Promise<InventoryTransaction>=>{
  const checks:InventoryTransaction=[];
  const fence=(table:string,key:Row,row:Row|undefined,fields:string[])=>{
   if(!row){checks.push({ConditionCheck:{TableName:table,Key:key,ConditionExpression:'attribute_not_exists('+Object.keys(key)[0]+')'}});return;}
   const names:Record<string,string>={},values:Row={};
   const conditions=fields.map((field,i)=>{names['#f'+i]=field;if(row[field]===undefined)return 'attribute_not_exists(#f'+i+')';values[':v'+i]=row[field];return '#f'+i+'=:v'+i;});
   checks.push({ConditionCheck:{TableName:table,Key:key,ConditionExpression:conditions.join(' AND '),ExpressionAttributeNames:names,...(Object.keys(values).length?{ExpressionAttributeValues:values}:{})}});
  };
  const lockKey={id:'AUTOMATION_STOCK_LOCK:'+source.id},lock=await get(candidateTable,lockKey);
  const owner=lock?.candidateId;
  if(owner&&owner===currentCandidateId&&lock.saleStarted!==true){
   return [{Update:{TableName:candidateTable,Key:lockKey,UpdateExpression:'SET saleStarted=:yes REMOVE candidateId',ConditionExpression:'candidateId=:owner AND '+(lock.saleStarted===undefined?'attribute_not_exists(saleStarted)':'saleStarted=:before'),ExpressionAttributeValues:{':owner':owner,':yes':true,...(lock.saleStarted===undefined?{}:{':before':lock.saleStarted})}}}];
  }
  fence(candidateTable,lockKey,lock,['candidateId','saleStarted']);
  if(!owner)return checks;
  if(typeof owner!=='string'||!/^[a-f0-9]{64}$/.test(owner)||lock.saleStarted!==true)throw blocked();
  const [candidate,automation,queue,plan]=await Promise.all([
   get(candidateTable,{id:owner}),get(candidateTable,{id:'AUTO:'+owner}),get(candidateTable,{id:'EC_JOB:'+owner}),get(workflowTable,{pk:'SALE_EC#'+owner})
  ]);
  const result=candidate?.result;
  if(candidate?.state!=='DONE'||!result||result.quantityDeferred||result.sourceId!==source.id||typeof result.soldId!=='string'||!result.soldId||result.soldId===source.id||!Number.isSafeInteger(result.soldQuantity)||result.soldQuantity<1||!Number.isSafeInteger(result.remainingQuantity)||!Number.isSafeInteger(source.quantity)||source.quantity<1||source.quantity>result.remainingQuantity)throw blocked();
  if(automation&&!['SALE_AUTO_ATTENTION','SALE_AUTO_COMPLETE'].includes(automation.state)||queue&&queue.state!=='SALE_EC_COMPLETE'&&queue.state!=='SALE_EC_ATTENTION')throw blocked();
  if(plan&&(!['REVIEW','ATTENTION','COMPLETE'].includes(plan.state)||plan.sourceId!==source.id||plan.candidateId!==owner||!Array.isArray(plan.rows)||plan.rows.length>6||plan.executionLeaseUntil>Date.now()||plan.rows.some((r:Row)=>r.state==='VERIFY_REQUIRED')))throw blocked();
  fence(candidateTable,{id:owner},candidate,['state','updatedAt','result']);
  fence(candidateTable,{id:'AUTO:'+owner},automation,['state','version','updatedAt']);
  fence(candidateTable,{id:'EC_JOB:'+owner},queue,['state','version','updatedAt']);
  fence(workflowTable,{pk:'SALE_EC#'+owner},plan,['state','token','updatedAt','rows','executionLeaseUntil']);
  const children=new Map<string,{kind:'desktop'|'adjustment';key:{pk:string}}>();
  for(const row of plan?.rows??[]){
   if(row.channel==='MERCARI_SHOPS'&&row.externalId)children.set('SALE_DESKTOP#'+desktopJobId({purpose:'STOCK',candidateId:owner,externalId:row.externalId}),{kind:'desktop',key:{pk:'SALE_DESKTOP#'+desktopJobId({purpose:'STOCK',candidateId:owner,externalId:row.externalId})}});
   if(row.adjustment){if(row.adjustment.inventoryId!==source.id||row.adjustment.candidateId!==owner)throw blocked();const pk=adjustmentKey(row.adjustment);children.set(pk,{kind:'adjustment',key:{pk}});}
  }
  for(const {kind,key} of children.values()){
   const receipt=await get(workflowTable,key);
   if(receipt&&(kind==='desktop'?receipt.state!=='COMPLETE'&&!(receipt.state==='ATTENTION'&&!receipt.writeStartedAt):!!receipt.pending||!Number.isSafeInteger(receipt.revision)||!Array.isArray(receipt.done)||receipt.done.some((step:unknown)=>!['CLEAR','EDIT','STOCK','PUBLISH'].includes(String(step)))))throw blocked();
   fence(workflowTable,key,receipt,kind==='desktop'?['state','version','writeStartedAt','leaseUntil']:['revision','complete','pending']);
  }
  return checks;
 };
}
