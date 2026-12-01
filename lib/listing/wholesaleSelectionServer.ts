import 'server-only';
import {createHash} from 'node:crypto';
import {GetCommand,PutCommand} from '@aws-sdk/lib-dynamodb';
import {inventoryDdb} from '@/lib/inventory/categoryPersistence';
import {ECONVENI_WORKFLOW_TABLE} from './econveni/runtimeStore';
import {validWholesaleRequest} from './wholesaleServer';
import {parseWholesaleRecovery,wholesaleRecovery} from './wholesaleRecovery';
import type {InventoryRole} from '@/lib/amplify/requireInventoryUser';

export async function importWholesaleSelection(role:InventoryRole,owner:string,value:unknown){
 if(!owner||!['ADMIN','EDITOR'].includes(role))throw Error('受付記録を保存する権限がありません。');
 const raw=JSON.stringify(value);if(raw.length>200000)throw Error('受付記録が大きすぎます。');
 const parsed=parseWholesaleRecovery(raw,owner);
 if(!parsed||!validWholesaleRequest(parsed.request)||parsed.rows.some(row=>row.name.length>2000||typeof row.displayId!=='string'||row.displayId.length>200))throw Error('元の受付記録を確認してください。');
 const recovery=wholesaleRecovery(parsed.request,parsed.rows,owner,parsed.results);
 const fingerprint=createHash('sha256').update(JSON.stringify(recovery.request)).digest('hex');
 const pk='ECONVENI#WHOLESALE_SELECTION#'+encodeURIComponent(owner)+'#'+recovery.request.mutationId;
 const read=async()=>(await inventoryDdb.send(new GetCommand({TableName:ECONVENI_WORKFLOW_TABLE,Key:{pk},ConsistentRead:true}))).Item;
 const previous=await read();
 if(previous){if(previous.actor!==owner||previous.fingerprint!==fingerprint)throw Error('同じ受付番号に別の選択記録があります。');return {count:previous.recovery.request.items.length};}
 const item={pk,actor:owner,fingerprint,recovery,importedAt:new Date().toISOString()};
 try{await inventoryDdb.send(new PutCommand({TableName:ECONVENI_WORKFLOW_TABLE,Item:item,ConditionExpression:'attribute_not_exists(pk)'}));}
 catch{const saved=await read();if(!saved||saved.actor!==owner||saved.fingerprint!==fingerprint)throw Error('受付記録をサーバーで確認できません。同じ記録から再確認してください。');}
 return {count:recovery.request.items.length};
}
