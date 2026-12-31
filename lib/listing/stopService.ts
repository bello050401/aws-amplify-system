import {protectedStop,protectedPageMessage} from '@/lib/listing/soldPageGuard';
import 'server-only';
import {manualLinkedStop} from './econveni/manualStop';
import {refreshSaleBinding} from './econveni/saleAdjustment';
import {manualWriteRestriction} from './econveni/manualWriteGuard';
import {getChannelListing} from './service';
import {nativeStop} from './econveni/nativeStop';
import {reviewBaseListing,executeBaseListing} from './base/manualLifecycle';
import type {EcChannel,EcReview} from './ecManagement';
import type {InventoryTransaction} from '@/lib/inventory/categoryPersistence';

/** Backend STOP-only operation. Caller must have an authenticated admin or private IAM worker boundary. */
export async function stopListing(id:string,channel:EcChannel,actor:string,token?:string,pinnedTarget?:{productId:string;listingId:string},guard?:{checks:()=>Promise<InventoryTransaction>;beforeSend:()=>Promise<void>;claimToken?:string},reconcileOnly=false):Promise<EcReview>{
 const base:EcReview={inventoryId:id,channel,operation:'STOP',title:'',status:'BLOCKED',message:'停止結果を確認できません。'};
 if(!actor||!['BASE','YAHOO','MERCARI_SHOPS'].includes(channel))return base;
 if(!reconcileOnly&&await protectedStop(id,channel))return {...base,message:protectedPageMessage};
 const manual=await manualLinkedStop(id,channel,actor,token,undefined,pinnedTarget,guard?.beforeSend,reconcileOnly);if(manual)return manual;
 if(!token)await refreshSaleBinding(id);
 const native=channel==='BASE'?await getChannelListing(id,'BASE'):null;
 const warning=await manualWriteRestriction(id,channel,channel==='BASE'?native?.externalListingId??null:undefined);
 if(warning)return {...base,message:warning};
 if(channel!=='BASE')return nativeStop(id,channel,actor,token,guard,reconcileOnly,pinnedTarget);
 if(reconcileOnly)return {...base,message:'前回のBASE停止結果が未確認です。停止は再送していません。'};
 if(!token)return {...base,...await reviewBaseListing(id,'STOP')};
 const r=await executeBaseListing(id,'STOP',token,guard);
 return {...base,status:r.ok?'DONE':'BLOCKED',message:r.message};
}
