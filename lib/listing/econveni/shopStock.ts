import {GetCommand} from '@aws-sdk/lib-dynamodb';
import {binding} from './saleAdjustment';
import {withEconveniAccount} from './accountWorkflow';
import {econveniCredentialStore} from './credentials';
import {EconveniHttpSession} from './httpSession';
import {ECONVENI_WORKFLOW_TABLE as table,econveniDatabase as db,econveniStore} from './runtimeStore';
import {postSaleMercari} from '@/lib/saleCandidates/desktopJobs';
import {candidateStore} from '@/lib/saleCandidates/store';
import {readSaleStock} from '@/lib/saleCandidates/saleStockServer';

export function shopVariant(raw:string,count:number){
 if(!Number.isSafeInteger(count)||count<1||!/^:\d+(?::[^:\r\n]*:)?$/.test(raw)||raw.trim()!==raw)throw Error('SHOP_VARIANTS');
 return raw.replace(/^:\d+/,':'+count);
}

// Reserve the parent edit once. The desktop receipt separately verifies the public listing.
export async function syncShopStock(input:Parameters<typeof postSaleMercari>[0]):ReturnType<typeof postSaleMercari>{
 if(input.targetQuantity<1)return {status:'REVIEW',message:'在庫0の停止はeコンビニの停止受付で確認してください。'};
 const id=input.inventoryId,store=econveniStore(id),session=new EconveniHttpSession();
 try{
  await withEconveniAccount(store,session,()=>econveniCredentialStore.credentials(),async()=>{
   const b=await binding(id,'MERCARI_SHOPS'),c=await candidateStore().get(input.candidateId);
   if(!b||b.item.updatedAt!==input.inventoryVersion||c?.state!=='DONE'||c.result?.sourceId!==id)throw Error('SHOP_BINDING');
   const stock=await readSaleStock(b.item,c.result.remainingQuantity,input.stockSnapshot);
   if(stock.quantity!==input.targetQuantity||input.stockSnapshot&&stock.fingerprint!==input.stockSnapshot.fingerprint)throw Error('SHOP_STOCK');
   const remote=await session.readExternalProduct(b.productId);
   if(remote.channels.MERCARI_SHOPS.listingId!==input.externalId||remote.inventoryMarker&&remote.inventoryMarker!==id)throw Error('SHOP_TARGET');
   const raw=(await session.saleProductFields(b.productId)).values.mercariShops_variants;
   const next=shopVariant(raw,input.targetQuantity);
   if(raw===next)return;
   const pk='ECONVENI#SHOP_STOCK#'+id+'#'+input.candidateId;
   if((await db.send(new GetCommand({TableName:table,Key:{pk},ConsistentRead:true}))).Item)throw Error('SHOP_UNKNOWN');
   await store.commitShopStock({pk,inventoryId:id,revision:0,updatedAt:'',productId:b.productId,listingId:input.externalId,quantity:input.targetQuantity},b.checks);
   try{await session.updateSaleFields(b.productId,{mercariShops_variants:raw},{mercariShops_variants:next});}catch{/* Read back before any further work. */}
   if((await session.saleProductFields(b.productId)).values.mercariShops_variants!==next)throw Error('SHOP_UNVERIFIED');
  });
 }catch(e){
  const failure=e as {code?:string;readyAt?:number};
  return failure.code==='WAIT_INTERVAL'?{status:'WAIT',nextAt:failure.readyAt,message:'eコンビニの送信間隔を待っています。'}:{status:'REVIEW',message:'eコンビニのメルカリShops商品番号・在庫数の照合が未完了です。'};
 }
 return postSaleMercari(input);
}
