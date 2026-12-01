import 'server-only';
import {GetCommand} from '@aws-sdk/lib-dynamodb';
import {inventoryDdb} from '@/lib/inventory/categoryPersistence';
import {ECONVENI_WORKFLOW_TABLE as table} from './econveni/runtimeStore';
import {wholesaleFinishKey,type WholesaleFinishIdentity,type WholesaleFinishReceipt,type WholesaleFinishTarget} from './wholesaleFinishCore';

// Keep historical receipts readable without resuming any external operation.
export const readWholesaleFinish=async(identity:Pick<WholesaleFinishIdentity,'inventoryId'|'inventoryVersion'>)=>(await inventoryDdb.send(new GetCommand({TableName:table,Key:{pk:wholesaleFinishKey(identity)},ConsistentRead:true}))).Item as WholesaleFinishReceipt|undefined;
export async function finishWholesaleStock(_identity:WholesaleFinishIdentity,_targets:WholesaleFinishTarget[],_wholesaleId:string,_normalSaleIds:string[],_authorize:()=>Promise<boolean>):Promise<string>{
 void [_identity,_targets,_wholesaleId,_normalSaleIds,_authorize];
 throw Error('卸販売は社内在庫のみの処理です。旧受付の販売停止・削除は再開しません。');
}
