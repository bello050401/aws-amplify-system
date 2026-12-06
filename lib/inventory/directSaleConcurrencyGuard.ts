import {GetCommand,type DynamoDBDocumentClient} from '@aws-sdk/lib-dynamodb';
import type {InventoryTransaction} from './categoryPersistenceCore';
import type {EconveniWorkflow} from '../listing/econveni/workflowStore';
import {SoldOutError} from './soldOutInput';

const conflict=()=>new SoldOutError('CONFLICT','同じ在庫のEC操作が進行中か、結果が未確認です。結果を確認してから商品を開き直してください。');
const idleLegacy=new Set(['IDLE','PREPARING','READY']);

/** Lease conditions are evaluated in the inventory transaction, never as an idle snapshot.
 * Every old Yahoo sender reserves under ACCOUNT before sending. A concurrent
 * acquire therefore conflicts with this transaction; an expired uncertain send
 * remains blocked by its durable inventory state, even after its lease expires. */
export function createDirectSaleConcurrencyGuard(db:DynamoDBDocumentClient,workflowTable:string,legacyTable:string|undefined){
 return async(inventoryId:string):Promise<InventoryTransaction>=>{
  if(!workflowTable||!legacyTable)throw new SoldOutError('UNCONFIRMED','旧EC操作の状態を確認できません。売却登録は開始していません。');
  const key={pk:'INVENTORY#'+inventoryId};
  const workflowKey={pk:'ECONVENI#INVENTORY#'+inventoryId};
  const [legacyResult,workflowResult]=await Promise.all([db.send(new GetCommand({TableName:legacyTable,Key:key,ConsistentRead:true})),db.send(new GetCommand({TableName:workflowTable,Key:workflowKey,ConsistentRead:true}))]);
  const row=legacyResult.Item,workflow=workflowResult.Item as EconveniWorkflow|undefined;
  const idle=new Set(['NOT_STARTED','SUCCEEDED','FAILED']);
  if(workflow&&(!Number.isSafeInteger(workflow.revision)||!idle.has(workflow.save?.state)||!workflow.channels||!['YAHOO','MERCARI_SHOPS'].every(c=>idle.has(workflow.channels[c as 'YAHOO'|'MERCARI_SHOPS']?.state))))throw conflict();
  if(row&&(!idleLegacy.has(String(row.stage))||!Number.isSafeInteger(row.revision)))throw conflict();
  const now=Date.now();
  return [
   {ConditionCheck:{TableName:workflowTable,Key:workflowKey,...(workflow?{ConditionExpression:'revision=:r',ExpressionAttributeValues:{':r':workflow.revision}}:{ConditionExpression:'attribute_not_exists(pk)'})}},
   ...[{table:workflowTable,pk:'ECONVENI#ACCOUNT'},{table:legacyTable,pk:'ACCOUNT'}].map(({table,pk})=>({ConditionCheck:{TableName:table,Key:{pk},ConditionExpression:'attribute_not_exists(leaseUntil) OR leaseUntil < :now',ExpressionAttributeValues:{':now':now}}})),
   {ConditionCheck:{TableName:legacyTable,Key:key,...(row?{ConditionExpression:'revision=:r',ExpressionAttributeValues:{':r':row.revision}}:{ConditionExpression:'attribute_not_exists(pk)'})}},
  ];
 };
}
