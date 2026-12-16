import type {SharedFields} from './protocol';

export interface ConfirmedSourceIdentity {inventoryId:string;sourceId:string;fields:SharedFields}
// Remove only known generated stock/channel prefixes for corroboration. Other
// human notes remain evidence and are never silently stripped to claim a link.
const title=(value:unknown)=>typeof value==='string'?value.normalize('NFKC').trim()
  .replace(/^(?:【(?:在庫\d+|BASE|ヤフオク|メルカリショップ)】)+/u,'').replace(/\s+/g,' '):'';

/** A collision only blocks CREATE. It never chooses a canonical sale or merges rows. */
export function findCreateIdentityCollision(inventoryId:string,desired:SharedFields,sources:ConfirmedSourceIdentity[]){
  const id=desired.externalProductId;
  if(typeof id!=='string'||!id)return;
  return sources.find(source=>{
    if(source.inventoryId===inventoryId)return false;
    const remote=source.fields,other=remote.externalProductId;
    if(typeof other!=='string'||!other)return false;
    const market=desired.market||remote.market;
    if(id===other&&market&&(!desired.market||!remote.market||desired.market===remote.market))return true;
    if(market!=='ヤフオク')return false;
    const numeric=(a:string,b:string)=>/^[a-z]\d+$/i.test(a)&&/^\d+$/.test(b)&&a.slice(1)===b;
    if(!numeric(id,other)&&!numeric(other,id))return false;
    const sameTitle=!!title(desired.name)&&title(desired.name)===title(remote.name);
    const sameBarcode=typeof desired.barcode==='string'&&!!desired.barcode&&desired.barcode===remote.barcode;
    return sameTitle||sameBarcode;
  });
}
