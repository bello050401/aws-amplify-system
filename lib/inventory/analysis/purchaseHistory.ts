import {createHash} from 'node:crypto';
import {dateOnly} from './period';
import type {PurchaseAuditEntry} from './types';

// Immutable read-model input. Never change the source ledger or inventory rows.
export const purchaseHistoryKey='analysis:purchase-receipts:v1';
export type ReceiptDay={
  date:string; source:'RESTAGE'|'TREFAC'; digest:string;
  // original ID, hammer price, billed units, pieces, non-merchandise pieces
  lines:[string,number,number,number|null,number][];
  rate:number;
  unlinked?:string[];
  settlement?:{
    total:number; admission:number; freight:number; other:number|null;
    adjustmentRate?:number;
    adjustments:[string,number,number][]; // original ID, signed item amount before fees, signed units
  };
};
export function scope(row:PurchaseAuditEntry) {
  if(/リステージ/.test(row.supplier)&&!row.lotIds.some(id=>!id.startsWith('RESTAGE:')&&!id.startsWith('ZAICO:')&&!(row.status==='unresolved'&&id.startsWith('BELLO_MANUAL:'))))return 'RESTAGE';
  if((/トレファク(?:業者|ライブネット|オークション)/.test(row.supplier)&&!row.lotIds.some(id=>!id.startsWith('TREFAC')&&!id.startsWith('ZAICO:')))||row.lotIds.some(id=>id.startsWith('TREFAC')))return 'TREFAC';
}
export function receiptDigest(entries:PurchaseAuditEntry[]){
  return createHash('sha256').update(JSON.stringify(entries.map(e=>JSON.stringify([e.inventoryIds,e.lotIds,e.status,e.amount,e.quantity,e.otherAmount,e.otherQuantity,e.supplier,e.issues,e.basis])).sort())).digest('hex');
}
export function applyPurchaseHistory(audit:PurchaseAuditEntry[],raw:unknown){
  if(!Array.isArray(raw))throw Error('INVALID_RECEIPTS');
  const groups=new Map<string,PurchaseAuditEntry[]>(),out:PurchaseAuditEntry[]=[];
  for(const entry of audit){
    const source=scope(entry);
    if(!source||entry.status==='excluded'){out.push(entry);continue;}
    const key=source+entry.date;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key)!.push(entry);
  }
  const seen=new Set<string>();
  const equipment=new Set<string>();
  for(const day of raw as ReceiptDay[])if(day.source==='RESTAGE')for(const [id,,,,nonStock] of day.lines)if(nonStock)equipment.add(id);
  for(const day of raw as ReceiptDay[]){
    const {date,source,lines,rate,digest}=day,key=source+date;
    if(!['RESTAGE','TREFAC'].includes(source)||!date||dateOnly(date)!==date||seen.has(key)||
      !/^[a-f0-9]{64}$/.test(digest)||!Number.isSafeInteger(rate)||rate<1000||rate>1500||
      !Array.isArray(lines)||!lines.length)throw Error('INVALID_RECEIPT_DAY');
    seen.add(key);
    const group=groups.get(key);
    if(!group)continue;
    if(receiptDigest(group)!==digest){
      groups.set(key,group.map(e=>({...e,provisionalAmount:undefined,provisionalBasis:undefined,issues:[...e.issues,'仕入記録が照合後に変更されたため再確認が必要です。']})));
      continue;
    }
    const ids=new Set<string>();
    let gross=0,qty=0,other=0,excluded=0,lots=0,unknown=false;
    for(const [id,hammer,units,pieces,nonStock] of lines){
      if(!/^\d+$/.test(id)||ids.has(id)||![hammer,units,pieces??1].every(n=>Number.isSafeInteger(n)&&n>0)||
        !Number.isSafeInteger(nonStock)||nonStock<0||nonStock>(pieces??0))throw Error('INVALID_RECEIPT_LINE');
      ids.add(id);
      const price=hammer*units*rate;
      if(!Number.isSafeInteger(price))throw Error('INVALID_RECEIPT_AMOUNT');
      gross+=source==='RESTAGE'?price:Math.round(price/1000)*1000;
      if(pieces===null)unknown=true;
      qty+=pieces??0;
      excluded+=nonStock;
      other+=Math.round(price/1000*nonStock/(pieces??1));
      if(pieces!==nonStock)lots++;
    }
    if(!Number.isSafeInteger(gross))throw Error('INVALID_RECEIPT_AMOUNT');
    let amount=Math.round(gross/1000);
    const statement=day.settlement;
    let unknownAllocation=false;
    const notes:string[]=[];
    if(statement){
      const {total,admission,freight,adjustments}=statement;
      if(source!=='RESTAGE'||![total,admission,freight,statement.other??0].every(Number.isSafeInteger)||admission<0||
        (statement.other??0)<0||!Array.isArray(adjustments))throw Error('INVALID_SETTLEMENT');
      let adjustment=0;
      for(const [id,delta,count] of adjustments){
        if(!/^\d+$/.test(id)||!Number.isSafeInteger(delta)||!Number.isSafeInteger(count)||delta*count<0)throw Error('INVALID_ADJUSTMENT');
        adjustment+=delta;qty+=count;
        notes.push('精算時の増減 ID '+id+' ／ '+count+'点 ／ 商品額 '+delta.toLocaleString('ja-JP')+'円（手数料・税の調整前）');
      }
      // Only use the invoiced buyer side, never the balance netted with sales.
      amount=total-admission;
      const adjustmentRate=statement.adjustmentRate??rate;
      if(![rate,1080].includes(adjustmentRate))throw Error('INVALID_ADJUSTMENT_RATE');
      const expected=(gross+adjustment*adjustmentRate)/1000+freight;
      if(!Number.isSafeInteger(amount)||!Number.isSafeInteger(qty)||!Number.isSafeInteger(adjustment)||Math.abs(amount-expected)>3)
        throw Error('SETTLEMENT_MISMATCH');
      unknownAllocation=statement.other===null||adjustments.some(([id])=>equipment.has(id));
      other=statement.other??0;
      if(unknownAllocation)notes.push('備品への配分が未確定のため商品仕入合計から保留');
      notes.push('精算書の買い合計 '+total.toLocaleString('ja-JP')+'円から入場料 '+admission.toLocaleString('ja-JP')+'円を除外。幹線輸送費等 '+freight.toLocaleString('ja-JP')+'円込み');
    }
    if(group.some(e=>e.amount!==null&&e.amount<0||e.issues.some(t=>/返品・取消の原本|共同購入のため/.test(t)))||!statement&&other>amount)continue;
    if(day.unlinked?.length){
      if(day.unlinked.some(id=>!ids.has(id))||new Set(day.unlinked).size!==day.unlinked.length)throw Error('INVALID_UNLINKED_ID');
      for(const [id,hammer,units,pieces] of lines)if(day.unlinked.includes(id)&&!group.some(e=>e.lotIds.some(l=>decodeURIComponent(l).split(/[:#]/).includes(id)))){
        out.push({date,supplier:source==='RESTAGE'?'リステージオークション':'トレファクライブネットオークション',inventoryIds:[],lotIds:[source+':'+date+'#'+id],
          status:'unresolved',basis:'落札原本にあり、商品登録との対応未確認。商品ID '+id,issues:['備品・キャンセル・共同購入等の区分は未確認'],
          ...(group.every(e=>e.merchandiseAmount!==null)&&!day.lines.find(l=>l[0]===id)?.[4]
            ?{provisionalAmount:Math.round(hammer*units*rate/1000),provisionalBasis:'商品登録未照合の落札明細（手数料等込み）'}:{}),
          amount:Math.round(hammer*units*rate/1000),quantity:pieces,merchandiseAmount:null,merchandiseQuantity:null,otherAmount:null,otherQuantity:null,lots:null});
      }
      continue;
    }
    groups.delete(key);
    out.push({date,supplier:source==='RESTAGE'?'リステージオークション':'トレファクライブネットオークション',
      status:unknown||unknownAllocation?'unresolved':'confirmed',basis:statement?'精算書・自社落札明細 '+lines.length+'ロット（精算日基準）':'自社落札明細 '+lines.length+'ロット。落札額に当時の原価係数 '+rate/1000+' を適用',
      inventoryIds:group.flatMap(e=>e.inventoryIds).sort(),lotIds:[...ids].map(id=>source+':'+date+'#'+id),
      issues:unknown?[...notes,'セット内容の点数が未確定']:notes,amount,quantity:unknown?null:qty,otherAmount:unknownAllocation ? null : other,otherQuantity:unknownAllocation?null:excluded,
      merchandiseAmount:unknownAllocation?null:amount-other,merchandiseQuantity:unknown||unknownAllocation?null:qty-excluded,lots:unknownAllocation?null:lots});
  }
  return out.concat(...groups.values()).sort((a,b)=>a.date.localeCompare(b.date)||a.supplier.localeCompare(b.supplier));
}
