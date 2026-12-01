import 'server-only';
import type {InventoryTransaction} from '@/lib/inventory/categoryPersistence';
import type {StockSplitResult} from '@/lib/inventory/stockSplitInput';
import type {ExternalProduct} from './econveni/manualSyncModel';
import type {WholesaleMercariProof} from './wholesaleMercariStock';
import type {WholesaleQuantityJob} from './wholesaleQuantityCore';

/** Retired entry points intentionally preserve old jobs and locks as evidence.
 * No enqueue, reconciliation, remote reads, or writes are authorized by wholesale. */
export function wholesaleQuantityWrites(_input:{result:StockSplitResult;source:Record<string,unknown>;products:ExternalProduct[];bindingChecks:InventoryTransaction;actor:string;mutationId:string;mercariProofs?:Record<string,WholesaleMercariProof>}):InventoryTransaction{
 void _input;
 throw Error('卸販売からEC数量更新は受け付けていません。');
}
export async function runPersistedWholesaleQuantity(_job:WholesaleQuantityJob,_reconcileOnly=false):Promise<void>{
 void [_job,_reconcileOnly];
 throw Error('旧受付のEC数量更新は停止しています。元の受付と販売先の結果を確認してください。');
}
export async function processWholesaleQuantityQueue(_deadline:number):Promise<number>{
 void _deadline;
 return 0;
}
