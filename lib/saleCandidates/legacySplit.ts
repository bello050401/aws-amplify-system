type Row=Record<string,unknown>;
const title=(v:unknown)=>String(v??'').replace(/^(?:【(?:在庫\d+|\d+点セット)】\s*)+/,'').trim();
export function possibleSplit(parent:Row,peer:Row){
 return parent.id!==peer.id&&!!parent.sourceInventoryId&&!!peer.sourceInventoryId&&parent.sourceInventoryId!==peer.sourceInventoryId&&
 !peer.deletedAt&&!peer.isDeleted&&!peer.saleEndDate&&!!parent.damageNotes&&parent.damageNotes===peer.damageNotes&&
 typeof peer.barcode==='string'&&/^tw\d{14}/.test(peer.barcode)&&Number.isSafeInteger(peer.quantity)&&Number(peer.quantity)>0&&
 title(parent.name).length>=15&&title(parent.name)===title(peer.name)&&
 ['transactionDate','saleStartDate','width','depth','height','listingNotes'].every(k=>!!parent[k]&&parent[k]===peer[k])&&
 typeof peer.saleStartDate==='string'&&peer.barcode.startsWith('tw'+peer.saleStartDate.replaceAll('-',''))&&
 typeof peer.createdAt==='string'&&peer.createdAt.slice(0,10)===peer.saleStartDate;
}
export function provenSplit(parent:Row,peer:Row,events:Row[],childEvents:Row[]){
 if(!possibleSplit(parent,peer))return false;
 const created=childEvents.filter(e=>e.inventoryId===peer.id&&e.fieldName==='ZAICO同期'&&e.newValue==='ZAICO ID '+peer.sourceInventoryId+' から新規作成 (SKU '+peer.sku+')');
 if(created.length!==1)return false;
 const rows=events.filter(e=>e.inventoryId===parent.id&&Math.abs(Date.parse(String(e.changedAt))-Date.parse(String(created[0].changedAt)))<=1000);
 const at=(key:string)=>rows.find(e=>e.fieldName===key);
 const q=at('数量'),location=at('locationId'),name=at('商品名');
 return !!q&&!!name&&!!location&&!!peer.locationId&&location.oldValue!==location.newValue&&location.oldValue===peer.locationId&&location.newValue===parent.locationId&&
 name.changedAt===q.changedAt&&location.changedAt===q.changedAt&&['数量','商品名','locationId'].every(k=>rows.filter(e=>e.fieldName===k).length===1)&&Number.isSafeInteger(Number(q.oldValue))&&Number.isSafeInteger(Number(q.newValue))&&
 Number(q.newValue)>0&&Number(q.oldValue)-Number(q.newValue)===peer.quantity&&
 String(name.oldValue).startsWith('【在庫'+q.oldValue+'】')&&String(name.newValue).startsWith('【在庫'+q.newValue+'】')&&
 title(name.oldValue)===title(parent.name)&&title(name.newValue)===title(parent.name);
}