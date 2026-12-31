import {soldListingReferences} from './overviewCatalog';
import {protectedStop} from '../soldPageGuard';
import type {EcChannel} from '../ecManagement';

// References are checked by external listing ID even when stock was split or re-linked.
export async function requireUnsoldTarget(id:string,channel:EcChannel,listing:string){
 if(!listing||await protectedStop(id,channel))throw Error('SALE_PAGE_PROTECTED');
 const refs=await soldListingReferences();
 if(Object.values(refs).some(ref=>ref?.[channel]?.includes(listing)))throw Error('SOLD_LISTING_PROTECTED');
}
