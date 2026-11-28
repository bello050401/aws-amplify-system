import 'server-only';
import { inventoryAuthMode, serverDataClient } from '@/lib/amplify/dataClient';
import { parseInventoryValue, type InventoryValueView } from './inventoryValue';
import {monthEndBoundary,lastClosedInventoryMonth} from './inventoryValueCalendar';

/** A single authenticated aggregate read. No scan or live fallback on dashboard load. */
export async function loadInventoryValue(month?:string): Promise<InventoryValueView> {
  try {
    if(month){monthEndBoundary(month);if(month>lastClosedInventoryMonth())return {status:'missing'};}
    let legacy=Boolean(month);
    let {data,errors}=await serverDataClient.models.SalesAggregateSnapshot.get(
      {id:month?`inventory:${month}:v2`:'current'}, {...inventoryAuthMode,selectionSet:['inventoryValueJson']},
    );
    // Preserve already confirmed months first, even when a newer-basis snapshot also exists.
    if(month&&!errors?.length&&!data?.inventoryValueJson){
      legacy=false;
      ({data,errors}=await serverDataClient.models.SalesAggregateSnapshot.get({id:`inventory:${month}:v3`},{...inventoryAuthMode,selectionSet:['inventoryValueJson']}));
    }
    if(errors?.length) return {status:'error'};
    if(!data?.inventoryValueJson) return {status:'missing'};
    const value=parseInventoryValue(data.inventoryValueJson,legacy);
    if(month&&value.month!==month)return {status:'error'};
    return {status:'ok',value};
  } catch {return {status:'error'};}
}
