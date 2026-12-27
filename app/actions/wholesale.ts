"use server";
import {getVerifiedInventoryAccess} from '@/lib/amplify/requireInventoryUser';
import {loadWholesale,saveWholesale,validWholesaleRequest} from '@/lib/listing/wholesaleServer';
import type {WholesaleSaveRequest} from '@/lib/listing/wholesale';
import {revalidatePath} from 'next/cache';
export async function loadWholesaleAction(){const access=await getVerifiedInventoryAccess();if(access.kind!=='authorized'||access.role!=='ADMIN'||!access.owner)throw Error('ログインしてください。');return {...await loadWholesale(access.role,access.owner),recoveryOwner:access.owner};}
export async function saveWholesaleAction(request:WholesaleSaveRequest){
 if(!validWholesaleRequest(request))throw Error('選択内容を確認してください。');
 try{
  const access=await getVerifiedInventoryAccess();if(access.kind!=='authorized'||access.role!=='ADMIN')throw Error('ログインしてください。');
  const actor=access.owner??access.role;
  const result=await saveWholesale(access.role,actor,request,async()=>{const current=await getVerifiedInventoryAccess();return current.kind==='authorized'&&['ADMIN','EDITOR'].includes(current.role)&&(current.owner??current.role)===actor;});
  // A cache refresh failure must never turn a committed operation into a retryable refusal.
  if(result.results.some(r=>r.status==='saved')){
   try{revalidatePath('/inventory');for(const row of result.results.filter(r=>r.status==='saved'))revalidatePath('/inventory/'+row.id);}
   catch{console.error('Wholesale saved; inventory path cache refresh failed.');}
  }
  return result;
 }catch(error){
  // saveWholesale contains every per-item write/result in its own catch. A
  // propagated error is a confirmed pre-write refusal, not an unknown commit.
  return {results:request.items.map(item=>({id:item.id,status:'failed' as const,message:error instanceof Error?error.message:'保存前の確認に失敗しました。'}))};
 }
}
