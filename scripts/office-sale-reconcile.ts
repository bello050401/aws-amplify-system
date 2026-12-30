import {getEcListingCatalogCore} from '../lib/listing/ecCatalogCore'
import {readSaleStock} from '../lib/saleCandidates/saleStockServer'
import {recoverBaseStopCore,executePostSaleCore} from '../lib/saleCandidates/postSaleCore'
import {readBaseItem} from '../lib/listing/base/manualLifecycle'
const deny=async()=>{throw Error('NO_EXTERNAL_WRITE')}
export async function reconcile(plan:any){
 if(!plan||!['ATTENTION','REVIEW'].includes(plan.state)||plan.remaining!==0||plan.availableQuantity!==0||plan.soldChannel==='BASE'||plan.rows.filter((r:any)=>r.channel==='BASE').length!==1)return
 const base=plan.rows.find((r:any)=>r.channel==='BASE')
 if(base.operation!=='STOP'||base.externalId!==plan.listingIds.BASE||plan.rows.some((r:any)=>r!==base&&r.state!=='DONE'))return
 const target=await readBaseItem(base.externalId)
 if(target.id!==base.externalId||target.visible!==false)return
 const ports={readStock:readSaleStock,catalog:(id:string)=>getEcListingCatalogCore('ADMIN',id),reviewStop:deny,executeStop:deny}
 const p=base.state==='DONE'?plan:await recoverBaseStopCore(ports,plan.candidateId,plan.actor,plan.token,base.externalId)
 if(p.state!=='REVIEW'||p.rows.some((r:any)=>r.state!=='DONE'))return
 return (await executePostSaleCore(ports,p.candidateId,p.actor,p.token,true,false)).state
}
import {exactListingInventoryIds} from '../lib/saleCandidates/listingMatch'
export async function exactBinding(channel:'YAHOO'|'BASE'|'MERCARI',listing:string){
 const ids=await exactListingInventoryIds(channel==='MERCARI'?'MERCARI_SHOPS':channel,listing)
 return ids.length===1?ids[0]:null
}
