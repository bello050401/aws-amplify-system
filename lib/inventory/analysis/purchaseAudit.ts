import {acquisitionUnitPrice} from '../purchaseCost';
import {selectInventoryValueRow} from '../inventoryValue';
import {supplierKey} from '../usedGoodsLedgerEvidence';
import {fields, acquisitionSources, manualAcquisitionLot, nonnegative, positive, readSources} from './normalize';
import {sourceDay} from './period';
import type {AcquisitionLot, AnalysisSource, Fact, PurchaseAuditEntry, MetadataRow} from './types';

// Estimate only a standalone root, never a supplier-day row or a split copy.
function estimate(row:AnalysisSource,supplier:string) {
  const unit=positive(acquisitionUnitPrice(row));
  const note=[row.note,row.adminMemo].join(' ').normalize('NFKC');
  if(!unit||(row.transactionType?.trim()&&row.transactionType.trim()!=='買受')||
     /返品|キャンセル|取消|取り消し|重複登録|仕入対象外/.test(note))return;
  let count=1,reason='登録価格1件分（購入点数は未照合）';
  const terms=note.match(/(\d+)点\s*([\d,]+)円購入/);
  const bundle=note.match(/まとめて取引[、, ]*(\d+)点各([\d,]+)円/);
  const purchased=positive(row.purchaseQuantity);
  if(/山分け|共同購入|共同仕入/.test(note)){
    if(!terms||!purchased||purchased>=Number(terms[1])||
       Math.round(Number(terms[2].replaceAll(',',''))/Number(terms[1]))!==unit)return;
    count=purchased;reason='共同購入の登録単価 × 自社購入数 '+count+'点';
  }else if(bundle&&Number(bundle[2].replaceAll(',',''))===unit){
    count=Number(bundle[1]);reason='購入メモの単価 × '+count+'点';
  }else if(purchased&&row.sourceSystem!=='ZAICO'&&!/リステージ|トレファク|トレジャー/.test(supplier)){
    count=purchased;reason='登録単価 × 購入数量 '+count+'点';
  }
  if(count>0&&Number.isSafeInteger(unit*count))return {
    provisionalAmount:unit*count,provisionalBasis:reason+'（別記送料は除外）'
  };
}

type Member={row:AnalysisSource;lot:AcquisitionLot|null;other:boolean};
const sum=(values:(number|null)[])=>values.every(v=>v!==null)&&Number.isSafeInteger(values.reduce<number>((s,v)=>s+(v??0),0)) ? values.reduce<number>((s,v)=>s+v!,0) : null;

/** Read-only acquisition reconciliation. Daily evidence never creates a product
 * lot, assigns a category, or mutates ledger/inventory/sales source records. */
export function reconcilePurchaseDays(rows:readonly AnalysisSource[], workflows:readonly {id:string;name:string}[], facts:readonly Fact[], asOf:string, metadataRows:readonly MetadataRow[]=[]):PurchaseAuditEntry[] {
  const sources=readSources(rows), masters=new Map(workflows.map(w=>[w.id,w.name]));
  const receiptLots=acquisitionSources(rows,asOf);
  const groups=new Map<string,Member[]>(), result:PurchaseAuditEntry[]=[];
  const factById=new Map(facts.map(f=>[f.id,f]));
  const consumed=new Set<string>();
  const reviewedLots=new Map(metadataRows.flatMap(r=>r.value.type==='lot'&&r.value.state==='confirmed'?[[r.value.id,r.value] as const]:[]));
  const assignments=new Map(metadataRows.flatMap(r=>r.value.type==='inventory'&&r.value.lotState==='confirmed'&&r.value.lotId?[[r.value.inventoryId,r.value.lotId] as const]:[]));
  for(const row of rows) {
    // The founding-era undated records are outside this audit.
    const custom=sources.custom.get(row.id)!;
    const lot=receiptLots.get(row.id);
    const date=sourceDay(row.transactionDate,asOf)??lot?.date;
    if(!date) continue;
    const supplier=supplierKey(row.counterpartyName);
    const shell:PurchaseAuditEntry={date,supplier,inventoryIds:[row.id],lotIds:[],status:'excluded',basis:'分割・売却コピー（新規仕入ではない）',issues:[],amount:null,quantity:null,merchandiseAmount:null,merchandiseQuantity:null,otherAmount:null,otherQuantity:null,lots:null};
    const root=sources.roots.get(row.id);
    if(row.transactionType?.trim()==='委託'){result.push({...shell,basis:'委託品（自社仕入対象外）'});continue;}
    if(row.deletedAt || root!==row.id) {
      result.push({...shell,status:root===null||row.deletedAt?'unresolved':'excluded',basis:row.deletedAt?'削除元の取引を要照合':root===null?'分割元不明':'分割・売却コピー（新規仕入ではない）'});
      continue;
    }
    const rawLot=lot??manualAcquisitionLot(row,custom,asOf);
    const assigned=assignments.get(row.id);
    const selected=assigned?reviewedLots.get(assigned)??null:rawLot?reviewedLots.get(rawLot.id)??rawLot:null;
    const member={row,lot:selected?.operation==='acquisition'?selected:null,other:selected?.merchandise===false||selectInventoryValueRow(row,masters).labels.includes('事務所備品')};
    // Only RESTAGE has a verified supplier-day receipt contract. Other daily
    // ledgers may represent different transactions and require explicit evidence.
    const identified=!!supplier&&!/^(メルカリ(?:Shops)?|ヤフオク!?|BASE)$/i.test(supplier);
    const groupDate=member.lot?.source==='RESTAGE'?member.lot.date:date;
    const groupSupplier=member.lot?.source==='RESTAGE'?'リステージオークション':supplier;
    const key=member.lot?.source==='RESTAGE'||identified ? JSON.stringify([groupDate,groupSupplier]) : JSON.stringify([groupDate,groupSupplier,member.lot?.id??row.id]);
    groups.set(key,[...(groups.get(key)??[]),member]);
  }
  // Repeated import keys and separately registered bundled auction IDs may
  // represent the same cost. Never include either as an extra estimate.
  const duplicates=new Set<string>(),owner=new Map<string,string>();
  for(const group of groups.values())for(const {row} of group){
    const keys:string[]=[];
    if(row.sourceSystem&&row.sourceInventoryId)keys.push(row.sourceSystem+':'+row.sourceInventoryId);
    const yahoo=fields(sources.custom.get(row.id)?.__yahooPurchaseImport)?.auctionId;
    if(typeof yahoo==='string')keys.push('auction:'+yahoo.replace(/^[a-z]/i,''));
    for(const match of [row.note,row.adminMemo].join(' ').normalize('NFKC').matchAll(/(?:ヤフオク仕入れ:|オークションID:|ヤフオク商品ID:|[(](?=[a-z][0-9]{9,12}[)]とまとめて取引)) *[a-z]?([0-9]{9,12})(?![0-9])/gi)){
      keys.push('auction:'+match[1]);
    }
    for(const key of keys){
      const previous=owner.get(key);
      if(previous&&previous!==row.id){duplicates.add(previous);duplicates.add(row.id);}
      owner.set(key,row.id);
    }
  }
  const reconciledGroups:Member[][]=[];
  for(const members of groups.values()) {
    const individualReceipts=members.every(m=>m.lot&&m.lot.source!=='RESTAGE'&&m.lot.costTotal!==null&&m.lot.quantity!==null&&
      (m.row.dailyPurchaseTotal==null||m.row.dailyPurchaseTotal===m.lot.costTotal&&m.row.purchaseQuantity===m.lot.quantity));
    if(!individualReceipts&&members.some(m=>m.row.dailyPurchaseTotal!=null||fields(sources.custom.get(m.row.id)?.__restageImport)?.ledger!=null))reconciledGroups.push(members);
    else {
      const byLot=new Map<string,Member[]>();
      for(const m of members){const id=m.lot?.id??m.row.id;byLot.set(id,[...(byLot.get(id)??[]),m]);}
      reconciledGroups.push(...byLot.values());
    }
  }
  // Union reconciled groups by every original ID, not just homogeneous
  // groups. A receipt embedded in a mixed supplier-day ledger and a copy in
  // another group cannot be confirmed independently. Mixed linked groups are
  // visibly unresolved rather than silently dropping or duplicating a receipt.
  const parents=reconciledGroups.map((_,i)=>i),ownerByLot=new Map<string,number>();
  function root(i:number):number {while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}return i;}
  for(const [i,members] of reconciledGroups.entries())for(const m of members)if(m.lot){
    const owner=ownerByLot.get(m.lot.id);
    if(owner!==undefined)parents[root(i)]=root(owner);else ownerByLot.set(m.lot.id,i);
  }
  const originalGroups=new Map<number,Member[][]>();
  for(const [i,members] of reconciledGroups.entries()){const key=root(i);originalGroups.set(key,[...(originalGroups.get(key)??[]),members]);}
  for(const linked of originalGroups.values()) {
    const members=linked.flat(),original=members[0].lot;
    const crossGroupConflict=linked.length>1&&(!original||members.some(m=>m.lot?.id!==original.id));
    members.sort((a,b)=>a.row.id.localeCompare(b.row.id));
    const first=members[0],restage=members.find(m=>m.lot?.source==='RESTAGE'), date=restage?.lot?.date??sourceDay(first.row.transactionDate,asOf)??first.lot!.date;
    const supplier=restage?'リステージオークション':supplierKey(first.row.counterpartyName);
    const entry:PurchaseAuditEntry={date,supplier,inventoryIds:members.map(m=>m.row.id).sort(),lotIds:[],status:'unresolved',basis:'原本の数量・金額を要確認',issues:[],amount:null,quantity:null,merchandiseAmount:null,merchandiseQuantity:null,otherAmount:null,otherQuantity:null,lots:null};
    for(const m of members)if(!m.lot||m.lot.costTotal===null||m.lot.quantity===null) {
      entry.issues.push(`原記録 ${m.row.id}: ${m.other?'事務所備品・':''}個別原本ID・購入数量・金額の根拠不足、または原本形式/口座の照合不能。現在庫数量から補完しない。`);
    }
    const unique=new Map<string,AcquisitionLot>();
    let conflict=crossGroupConflict;
    if(crossGroupConflict)entry.issues.push('同じ原本IDが別の日計・仕入先グループに含まれるため取引全体が未確定');
    for(const m of members) {
      const lot=m.lot;
      if(!lot)continue;
      const previous=unique.get(lot.id);
      if(previous&&(previous.costTotal!==lot.costTotal||previous.quantity!==lot.quantity)) {
        conflict=true;entry.issues.push(`原本 ${lot.id}: 同じIDの金額または購入数量が不一致`);
      }
      unique.set(lot.id,lot);
      consumed.add(lot.id);
      if(lot.date!==date || m.row.transactionDate&&sourceDay(m.row.transactionDate,asOf)!==lot.date || m.row.transactionType?.trim()&&m.row.transactionType.trim()!=='買受')conflict=true;
    }
    entry.lotIds=[...unique.keys()].sort();
    const daily=members.some(m=>m.row.dailyPurchaseTotal!=null||fields(sources.custom.get(m.row.id)?.__restageImport)?.ledger!=null);
    const individualReceipt=unique.size===1&&members.every(m=>m.lot&&m.lot.source!=='RESTAGE'&&m.lot.costTotal!==null&&m.lot.quantity!==null&&
      (m.row.dailyPurchaseTotal==null||m.row.dailyPurchaseTotal===m.lot.costTotal&&m.row.purchaseQuantity===m.lot.quantity));
    // A dated single-item ledger with a matching independent purchase price.
    // Never treat a generic marketplace, ambiguous record or shared day as one receipt.
    const single=first.row;
    const standalone=daily&&!individualReceipt&&!conflict&&!restage&&members.length===1&&unique.size===0&&
      single.transactionType==='買受'&&single.purchaseQuantity===1&&single.dailyPurchaseTotal===single.purchasePrice&&
      positive(single.purchasePrice)&&!single.shippingCost&&supplier&&!/リステージ|トレファク|トレジャー|メルカリ|ヤフオク|Yahoo|BASE/i.test(supplier)&&
      !/返品|キャンセル|取消|山分け|共同|暫定|領収書番号|商品ID|注文番号|オークションID/.test([single.note,single.adminMemo].join(' '))&&
      !['__restageImport','__trefacImport','__yahooPurchaseImport'].some(k=>Object.hasOwn(sources.custom.get(single.id)!,k));
    if(standalone) {
      const amount=single.purchasePrice!;
      Object.assign(entry,{status:'confirmed',basis:'単独の買受記録で日計・購入単価・数量1点が一致',amount,quantity:1,
        merchandiseAmount:first.other?0:amount,merchandiseQuantity:first.other?0:1,otherAmount:first.other?amount:0,otherQuantity:first.other?1:0,lots:first.other?0:1,issues:[]});
    } else if(daily&&!individualReceipt) {
      const totals:number[]=[], quantities:number[]=[];
      let complete=true;
      for(const m of members) {
        const ledger=fields(fields(sources.custom.get(m.row.id)?.__restageImport)?.ledger);
        const total=m.row.dailyPurchaseTotal==null?nonnegative(ledger?.purchaseTotal):nonnegative(m.row.dailyPurchaseTotal);
        const quantity=m.row.purchaseQuantity==null?positive(ledger?.quantity):positive(m.row.purchaseQuantity);
        if(total===null||quantity===null)complete=false;
        else {totals.push(total);quantities.push(quantity);}
        if(ledger && (nonnegative(ledger.purchaseTotal)!==total || positive(ledger.quantity)!==quantity))conflict=true;
        if(m.row.transactionType?.trim()&&m.row.transactionType.trim()!=='買受')conflict=true;
        if(restage&&supplierKey(m.row.counterpartyName)!=='リステージオークション')conflict=true;
        // Without fully verified freight allocation, repeated shipping cells may
        // themselves be day-wide copies. Never silently discard or multiply them.
        if(m.row.shippingCost!=null&&m.row.shippingCost!==0)conflict=true;
      }
      const lots=[...unique.values()].filter(l=>l.source==='RESTAGE');
      entry.lotIds=lots.map(l=>l.id).sort();
      if(lots.some(l=>{const f=factById.get(l.id);return f&&(f.amount!==l.costTotal||f.quantity!==l.quantity);}))conflict=true;
      const cost=sum(lots.map(l=>l.costTotal)), qty=sum(lots.map(l=>l.quantity));
      const consistent=complete&&new Set(totals).size===1&&new Set(quantities).size===1;
      const full=consistent&&cost===totals[0]&&qty===quantities[0];
      // Require independent source provenance in addition to repeated ledger cells.
      const corroborated=lots.length>0 && lots.every(l=>l.costTotal!==null&&l.quantity!==null) &&
        cost!==null&&qty!==null&&cost<=totals[0]&&qty<=quantities[0];
      if(supplier==='リステージオークション'&&consistent&&!conflict&&corroborated&&(members.length>1||full)) {
        entry.amount=totals[0];entry.quantity=quantities[0];entry.status='confirmed';
        entry.basis=full?'同一開催日の日計と原本ロットが金額・数量とも完全一致':'同一開催日・仕入先の日計を1回（原本は部分一致、商品別配賦は未確定）';
        entry.lots=full?lots.length:null;
        const other=members.filter(m=>m.other);
        const otherLots=new Map(other.filter(m=>m.lot).map(m=>[m.lot!.id,m.lot!]));
        const scopeConflict=[...otherLots.keys()].some(id=>members.some(m=>!m.other&&m.lot?.id===id));
        entry.otherAmount=other.length&&!other.every(m=>m.lot)||scopeConflict?null:sum([...otherLots.values()].map(l=>l.costTotal));
        entry.otherQuantity=other.length&&!other.every(m=>m.lot)||scopeConflict?null:sum([...otherLots.values()].map(l=>l.quantity));
        if(full)entry.lots=entry.otherAmount===null||entry.otherQuantity===null?null:lots.filter(l=>!otherLots.has(l.id)).length;
        entry.merchandiseAmount=entry.otherAmount===null?null:nonnegative(entry.amount-entry.otherAmount);
        entry.merchandiseQuantity=entry.otherQuantity===null?null:nonnegative(entry.quantity-entry.otherQuantity);
        if(!full)entry.issues.push('日計は確定。原本未照合の複写行・内訳を別ロットとして加算しない。');
        if(entry.otherAmount===null||entry.otherQuantity===null)entry.issues.push('事務所備品の配賦が未確定。商品仕入小計には含めない。');
      } else entry.issues.push('日計・数量・原本の不一致、別取引または返品の可能性。推測で補完しない。');
    } else if(!conflict&&unique.size===1) {
      const lot=[...unique.values()][0];
      const fact=factById.get(lot.id);
      entry.amount=lot.costTotal;entry.quantity=lot.quantity;entry.lots=lot.costTotal!==null&&lot.quantity!==null?1:null;
      entry.basis=lot.source==='RESTAGE'?'落札原本の商品ID・開催日・表示数量・落札額':'仕入原本IDまたは明示された購入数量（現在庫数量は不使用）';
      if(members.every(m=>m.other)) {entry.otherAmount=lot.costTotal;entry.otherQuantity=lot.quantity;entry.merchandiseAmount=0;entry.merchandiseQuantity=0;entry.lots=0;}
      else if(members.every(m=>!m.other)) {entry.otherAmount=0;entry.otherQuantity=0;entry.merchandiseAmount=fact?.amount??lot.costTotal;entry.merchandiseQuantity=fact?.quantity??lot.quantity;}
      else entry.issues.push('同じ原本IDの事務所備品区分が不一致');
      entry.status=entry.merchandiseAmount!==null&&entry.merchandiseQuantity!==null?'confirmed':'unresolved';
    }
    if(entry.status==='unresolved'){
      const codes=members.map(m=>m.row.sku).filter(Boolean);
      if(codes.length)entry.issues.unshift('管理番号 '+codes.join(' / '));
      if(members.some(m=>m.other))entry.issues.push('事務所備品を含むため配賦を要確認');
      if(members.some(m=>/山分け|共同購入|共同仕入/.test(m.row.note??'')))entry.issues.push('共同購入のため自社負担額を要確認');
      if(members.some(m=>/送料.*(未確認|要確認|暫定)/.test(m.row.note??'')))entry.issues.push('仕入送料を要確認');
    }
    if(entry.status==='unresolved'&&members.some(m=>/返品|取消/.test(m.row.transactionType??'')))entry.issues.push('返品・取消の原本IDと差引数量・金額を要確認');
    if(entry.status==='unresolved'&&entry.merchandiseAmount===null&&!conflict&&!daily&&members.length===1&&
        !first.other&&!duplicates.has(first.row.id)&&!assignments.has(first.row.id)&&!restage&&(!first.lot||first.lot.source==='ZAICO'||first.lot.source==='BELLO_MANUAL')){
      Object.assign(entry,estimate(first.row,supplier));
    }
    entry.issues.sort();
    result.push(entry);
  }
  // Explicit reviewed lots, returns and cancellations retain existing validation.
  for(const f of facts)if(!consumed.has(f.id)&&f.date)result.push({date:f.date,supplier:'確認済みメタデータ',inventoryIds:[],lotIds:[f.id],status:f.amount===null||f.quantity===null?'unresolved':'confirmed',basis:'確認済みロット・返品・取消',issues:[],amount:f.amount,quantity:f.quantity,merchandiseAmount:f.amount,merchandiseQuantity:f.quantity,otherAmount:0,otherQuantity:0,lots:f.lotCount});
  for(const row of metadataRows) {
    const lot=row.value;
    if(lot.type!=='lot'||!lot.merchandise||factById.has(lot.id)||consumed.has(lot.id))continue;
    const date=sourceDay(lot.date,asOf);if(!date)continue;
    result.push({date,supplier:lot.source,inventoryIds:[],lotIds:[lot.id],status:'unresolved',basis:'メタデータの原本・状態・返品/取消の対応を要照合',issues:['確定した差引取引として採用できないため金額・数量は未確定'],amount:null,quantity:null,merchandiseAmount:null,merchandiseQuantity:null,otherAmount:null,otherQuantity:null,lots:null});
  }
  return result.sort((a,b)=>a.date.localeCompare(b.date)||a.supplier.localeCompare(b.supplier)||a.inventoryIds.join().localeCompare(b.inventoryIds.join()));
}
