import 'server-only';
import {GetCommand} from '@aws-sdk/lib-dynamodb';
import {inventoryDdb,inventoryTable} from '@/lib/inventory/categoryPersistence';
import {validTurnoverOverrides} from './settings';

/** The same consistent-read settings source is used by web and mobile reports. */
export async function loadTurnoverSettings():Promise<{revision:number;overrides:Record<string,unknown>}> {
  const {Item}=await inventoryDdb.send(new GetCommand({TableName:inventoryTable('InventoryAnalysisMetadata'),
    Key:{scope:'turnover-settings',id:'current'},ConsistentRead:true}));
  if(!Item)return {revision:0,overrides:{}};
  const overrides=JSON.parse(Item.valueJson);
  if(!Number.isSafeInteger(Item.revision)||Item.revision<1||!validTurnoverOverrides(overrides))throw Error('settings_invalid');
  return {revision:Item.revision,overrides};
}
