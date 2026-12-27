"use server";
import {getVerifiedInventoryAccess} from '@/lib/amplify/requireInventoryUser';
import {loadWholesaleResumptions,resumeWholesaleReceipt} from '@/lib/listing/wholesaleResumeServer';
import {revalidatePath} from 'next/cache';

export async function loadWholesaleResumptionsAction(){
 const access=await getVerifiedInventoryAccess();if(access.kind!=='authorized'||access.role!=='ADMIN'||!access.owner)throw Error('ログインしてください。');
 return loadWholesaleResumptions(access.role,access.owner);
}
export async function resumeWholesaleReceiptAction(key:string){
 const access=await getVerifiedInventoryAccess();if(access.kind!=='authorized'||access.role!=='ADMIN'||!access.owner)throw Error('ログインしてください。');
 const role=access.role,owner=access.owner;
 const response=await resumeWholesaleReceipt(role,owner,key,async()=>{const current=await getVerifiedInventoryAccess();return current.kind==='authorized'&&current.owner===owner&&current.role===role&&['ADMIN','EDITOR'].includes(current.role);});
 if(response.result.status==='saved'||response.result.status==='already'){try{revalidatePath('/inventory');revalidatePath('/inventory/listings/wholesale');revalidatePath('/inventory/'+response.result.id);}catch{console.error('Wholesale receipt resumed; cache refresh failed.');}}
 return response;
}
