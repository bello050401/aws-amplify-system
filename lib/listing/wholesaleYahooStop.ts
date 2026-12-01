import 'server-only';
import type {WholesaleFinishReceipt,WholesaleFinishTarget} from './wholesaleFinishCore';
import type {EcReview} from './ecManagement';

/** Retired wholesale adapter: old receipts never authorize an external STOP. */
export async function stopWholesaleYahoo(_target:WholesaleFinishTarget,receipt:WholesaleFinishReceipt,_reconcileOnly=false,_authorize:()=>Promise<boolean>=async()=>false,_reserveFullSend?:()=>Promise<void>):Promise<EcReview>{
 void [_target,_reconcileOnly,_authorize,_reserveFullSend];
 return {inventoryId:receipt.inventoryId,channel:'YAHOO',operation:'STOP',title:'',status:'BLOCKED',message:'卸販売は社内在庫のみの処理です。旧受付のヤフオク取消は再開しません。'};
}
