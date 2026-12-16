import {acquisitionUnitPrice} from './purchaseCost';
import {hasRecordedLedgerEntry,ordinaryFurnitureForLedger,ledgerAddressPlaceholder,ledgerDescription,ledgerFeature,ledgerPublicName,legacyRecordedAmount,purchaseMemo,resolveLedgerSources} from './usedGoodsLedgerEvidence';
/** Read-only ledger projection. Quantity uses the stock field as requested by the owner. */
export type LedgerSource = Record<string, unknown>;
export interface UsedGoodsLedgerRow {
  inventoryId: string; managementNumber: string; direction: '受入れ' | '払出し';
  date: string; transactionType: string; name: string; itemType: string;
  quantity: number | null; feature: string; counterpartyName: string;
  counterpartyAddress: string; counterpartyOccupation: string;
  verification: string; unitPrice: number | null; recordedTotal: number | null;
  purchaseAmount: number | null; shipping: number | null; total: number | null; amountBasis: string;
  transactionKey: string; market: string; issues: string[];
  evidence?:string[]; memoKey?:string; memoAmount?:number; memoQuantity?:number; memoMinimumQuantity?:number;
}
export interface LedgerTransaction {
  key: string; date: string; counterpartyName: string; itemTypes: string;
  quantity: number | null; purchaseAmount: number | null; shipping: number | null; total: number | null; products: number; issues: string[];
}
export interface LedgerIssue { inventoryId: string; managementNumber: string; name: string; date: string; message: string }
export interface LedgerSupplierDay {
  key:string;date:string;counterpartyName:string;counterpartyAddress:string;counterpartyOccupation:string;verification:string;
  inventoryIds:string[];
  transactionType:string;itemTypes:string;references:string;products:number;quantity:number|null;purchaseAmount:number|null;shipping:number|null;total:number|null;amountBasis:string;issues:string[];
}
export interface UsedGoodsLedger {
  year: number; generatedAt: string; rows: UsedGoodsLedgerRow[];
  transactions: LedgerTransaction[]; supplierDays:LedgerSupplierDay[]; issues: LedgerIssue[]; omittedSplits: number;
  omittedLowValue: number;
  exclusions: {inventoryId:string;managementNumber:string;date:string;reason:string}[];
}
export const LEDGER_SOURCE_FIELDS = [
  'id','sku','name','quantity','unit','sourceSystem','sourceInventoryId','transactionDate',
  'usedGoodsItemType','purchaseQuantity','transactionType','identityVerificationMethod',
  'counterpartyName','counterpartyOccupation','counterpartyAddress','purchasePrice',
  'dailyPurchaseTotal','shippingCost','categoryId','categoryIds','saleEndDate','salePrice','market','customFields','deletedAt','listingPartition','createdAt',
  'note','barcode',
] as const;
export function ledgerObject(raw: unknown): Record<string, unknown> {
  let v = raw;
  for (let i=0; i<5 && typeof v==='string'; i++) { try { v=JSON.parse(v); } catch { return {}; } }
  return v && typeof v==='object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
}
const str = (v: unknown) => typeof v==='string' ? v.trim() : typeof v==='number' ? String(v) : '';
const number = (v: unknown): number | null => (typeof v==='number'||typeof v==='string'&&v.trim()!=='') && Number.isFinite(Number(v)) && Number(v)>=0 ? Number(v) : null;
const blank = (v:unknown) => v===null||v===undefined||typeof v==='string'&&v.trim()==='';
const stockQuantity=(v:unknown)=>blank(v)?0:number(v);
const money = (v:unknown) => {const n=number(v);return n!==null&&Number.isSafeInteger(n)?n:null;};
const sum = (values:(number|null)[]) => values.every(v=>v!==null) ? values.reduce<number>((n,v)=>n+v!,0) : null;
/** Workflow tags and staff memos are not descriptions of the goods. */
export function ledgerItemDescription(source:LedgerSource):string {
  return ledgerDescription(source);
}
export function ledgerDate(value: unknown): string {
  const s=str(value); if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
  const d=new Date(s+'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10)===s ? s : '';
}
export function ledgerYear(raw: unknown): number {
  if (!/^\d{4}$/.test(String(raw)) || Number(raw)<1900 || Number(raw)>2100) throw Error('出力する年を1900〜2100年で指定してください。');
  return Number(raw);
}
function management(r: LedgerSource) { return str(r.sourceSystem)==='ZAICO' && str(r.sourceInventoryId) ? str(r.sourceInventoryId) : str(r.sku)||str(r.id); }
const supplierName=(name:string)=>name.normalize('NFKC').replace(/[\s　]+/g,' ').trim();
const unidentifiedSupplier=(name:string)=>!name||/^(ヤフオク!?|Yahoo!?オークション|メルカリ(?:Shops)?|BASE)$/i.test(name.replace(/\s/g,''));
function supplierDayKey(row:UsedGoodsLedgerRow){const supplier=supplierName(row.counterpartyName);return JSON.stringify([row.date,unidentifiedSupplier(supplier)?`仕入先未特定:${row.inventoryId}`:supplier]);}
function missing(row: UsedGoodsLedgerRow): string[] {
  const fields: [unknown,string][] = [[row.transactionType,'取引区分'],[row.itemType,'品目'],[row.quantity!==null,'数量'],[row.feature,'古物の特徴'],[row.counterpartyName,'相手方氏名・名称'],[row.counterpartyAddress,'相手方住所'],[row.counterpartyOccupation,'相手方職業']];
  if(row.direction==='受入れ') fields.push([row.verification,'本人確認方法']);
  return fields.filter(([value])=>!value).map(([,label])=>label+'が未記録');
}
/** No grouping by title/barcode: separate acquisitions can legitimately share both. */
export function buildUsedGoodsLedger(sources: LedgerSource[], selectedYear: number, generatedAt=new Date().toISOString()): UsedGoodsLedger {
  sources=sources.map(source=>({...source,purchasePrice:acquisitionUnitPrice(source)}));
  const year=ledgerYear(selectedYear), prefix=String(year)+'-';
  const rows: UsedGoodsLedgerRow[]=[], issues: LedgerIssue[]=[], transactions=new Map<string,LedgerTransaction>();
  const seenImports=new Map<string, string>(); let omittedSplits=0;
  const resolved=resolveLedgerSources(sources),evidence=new Map(resolved.map(r=>[str(r.source.id),r.references]));
  const sorted=resolved.map(r=>r.source).sort((a,b)=>str(a.createdAt).localeCompare(str(b.createdAt))||str(a.id).localeCompare(str(b.id)));
  const byId=new Map(sources.map(r=>[str(r.id),r]));
  const quantities=new Map(sources.map(r=>[str(r.id),stockQuantity(r.quantity)]));
  // Split records are not new purchases, but their remaining units still belong
  // to the original acquisition. Include each descendant once in the root count.
  for(const child of sources){
    const seen=new Set<string>([str(child.id)]);let parentId=str(ledgerObject(ledgerObject(child.customFields).__belloStockSplit).sourceInventoryId),rootId='';
    while(parentId&&byId.has(parentId)&&!seen.has(parentId)){seen.add(parentId);rootId=parentId;parentId=str(ledgerObject(ledgerObject(byId.get(parentId)!.customFields).__belloStockSplit).sourceInventoryId);}
    if(rootId&&!parentId)quantities.set(rootId,sum([quantities.get(rootId)??null,stockQuantity(child.quantity)]));
  }
  for (const source of sorted) {
    const c=ledgerObject(source.customFields), restage=ledgerObject(c.__restageImport), yahoo=ledgerObject(c.__yahooPurchaseImport), split=ledgerObject(c.__belloStockSplit);
    const id=str(source.id), managementNumber=management(source), name=ledgerPublicName(source.name);
    const issue=(message:string,date=str(source.transactionDate))=>issues.push({inventoryId:id,managementNumber,name,date,message});
    const date=ledgerDate(source.transactionDate), saleDate=ledgerDate(source.saleEndDate);
    const hasPurchase=['transactionDate','transactionType','purchaseQuantity','counterpartyName','usedGoodsItemType'].some(k=>source[k]!=null&&source[k]!=='');
    const sourceId=str(split.sourceInventoryId);
    if(sourceId) {
      if(date.startsWith(prefix)) omittedSplits++;
      if(!byId.has(sourceId)) issue('分割元の商品が見つかりません。仕入れ記録の原本を確認してください。');
    } else if(!date && hasPurchase) {
      // Never silently assign unknown dates to the year the inventory was created.
      issue('取引日が未登録または不正です。対象年を判定できないため台帳本体には含めていません。');
    }
    if(date.startsWith(prefix) && !sourceId) {
      const importKey=restage.goodsId && restage.date ? `RESTAGE:${restage.date}:${restage.goodsId}` : yahoo.auctionId ? `YAHOO:${yahoo.auctionId}` : '';
      if(importKey && seenImports.has(importKey)) {
        issue(`同じ仕入れIDの重複記録です（先行記録：${seenImports.get(importKey)}）。二重計上を避けて受入れから除外しました。`,date);
      } else {
        if(importKey) seenImports.set(importKey,managementNumber);
        const auctionLedger=ledgerObject(restage.ledger);
        const key=restage.goodsId ? `RESTAGE:${str(restage.date)}` : yahoo.auctionId ? `YAHOO:${str(yahoo.orderId)||str(yahoo.auctionId)}` : '';
        const imported=Boolean(restage.goodsId||yahoo.auctionId);
        const quantity=quantities.get(id)??null;
        // Yahoo's stored unit price already includes allocated shipping and can be rounded.
        // Use the exact acquisition amounts, not unitPrice * quantity + shipping.
        const shipping=!blank(source.shippingCost)?money(source.shippingCost):!blank(yahoo.shipping)?money(yahoo.shipping):0;
        const legacy=legacyRecordedAmount({...source,quantity}),memo=!imported?purchaseMemo(source):null;
        const purchaseAmount=yahoo.auctionId ? money(yahoo.itemTotal) : restage.goodsId?null:legacy.amount;
        const row: UsedGoodsLedgerRow={inventoryId:id,managementNumber,direction:'受入れ',date,
          transactionType:str(source.transactionType),name,itemType:ledgerItemDescription(source),quantity,
          feature:ledgerFeature(source),counterpartyName:str(source.counterpartyName),counterpartyAddress:str(source.counterpartyAddress),
          counterpartyOccupation:str(source.counterpartyOccupation),
          verification:str(source.identityVerificationMethod),unitPrice:money(source.purchasePrice),
          recordedTotal:money(source.dailyPurchaseTotal),purchaseAmount,shipping,total:purchaseAmount===null?null:sum([purchaseAmount,shipping]),
          amountBasis:yahoo.auctionId?'購入通知の商品金額＋配分済み送料（送料込み単価から再加算しません）':restage.goodsId?'開催日の確定購入金額で集計':legacy.basis,transactionKey:key,market:'',issues:[],evidence:evidence.get(id)||[]};
        // A memo shared by the same acquisition barcode is a lot total, not a total
        // to add on every split page. Require recorded price corroboration as well.
        if(memo&&str(source.barcode)&&row.unitPrice!==null&&row.counterpartyName&&!/^(ヤフオク!?|Yahoo!?オークション|メルカリ(?:Shops)?|BASE)$/i.test(row.counterpartyName.replace(/\s/g,''))){
          const unit=memo.amount/memo.quantity,multiple=unit>0?row.unitPrice/unit:0;
          if(multiple>=1&&multiple<=memo.quantity&&Math.abs(row.unitPrice-Math.round(multiple)*unit)<=1){
            row.memoKey=JSON.stringify([date,str(source.counterpartyName),str(source.barcode),memo.quantity,memo.amount]);
            row.memoAmount=memo.amount;row.memoQuantity=memo.quantity;row.memoMinimumQuantity=Math.round(multiple)*Math.max(1,number(source.quantity)||1);
            row.evidence!.push(`備考：${memo.excerpt}（購入価格と照合）`);
          }
        }
        row.issues.push(...missing(row));
        if(row.counterpartyAddress==='履歴あり')row.issues.push('住所欄は「履歴あり」のみ。保存済みの同一仕入先の履歴から実住所を一意に復元できません。');
        else if(ledgerAddressPlaceholder(row.counterpartyAddress))row.issues.push(`住所欄の「${row.counterpartyAddress}」は実住所の記録ではありません。`);
        if(source.deletedAt)row.issues.push('削除済み商品に残っている取引記録');
        if(source.listingPartition==='MERGED')row.issues.push('在庫合算後の元商品に残っている取引記録');
        rows.push(row);
        if(key) {
          const groupPurchase=restage.goodsId ? money(auctionLedger.purchaseTotal) : purchaseAmount;
          const total=sum([groupPurchase,shipping]);
          const groupQuantity=quantity;
          const old=transactions.get(key);
          if(!old)transactions.set(key,{key,date,counterpartyName:row.counterpartyName,itemTypes:row.itemType,quantity:groupQuantity,purchaseAmount:groupPurchase,shipping,total,products:1,issues:[]});
          else {
            old.products++;
            old.itemTypes+='\n\n'+row.itemType;
            if(restage.goodsId) {
              if(old.purchaseAmount!==groupPurchase||old.date!==date||old.counterpartyName!==row.counterpartyName) {
                old.issues.push('同じ開催日の仕入れ合計に不一致があります。');old.purchaseAmount=null;old.quantity=null;
              }
              old.quantity=sum([old.quantity,groupQuantity]);
            } else {
              old.purchaseAmount=sum([old.purchaseAmount,groupPurchase]);
              old.quantity=old.quantity===null||groupQuantity===null?null:old.quantity+groupQuantity;
              if(old.date!==date||old.counterpartyName!==row.counterpartyName) old.issues.push('同一注文の取引日・相手方を確認してください。');
            }
            old.shipping=sum([old.shipping,shipping]);old.total=sum([old.purchaseAmount,old.shipping]);
          }
        }
      }
    }
    if(saleDate.startsWith(prefix)) {
      // A stock split inherits old sale fields; only an actual sale split is a new disposal.
      if(sourceId && split.operation!=='SOLD_OUT' && !c.__belloSale) continue;
      if(source.listingPartition==='MERGED') continue;
      const sale=ledgerObject(c.__belloSale);
      const row:UsedGoodsLedgerRow={inventoryId:id,managementNumber,direction:'払出し',date:saleDate,transactionType:'売却',name,
        itemType:ledgerItemDescription(source),quantity:number(sale.physicalQuantity??source.quantity),feature:ledgerFeature(source),
        counterpartyName:str(c.saleCounterpartyName),counterpartyAddress:str(c.saleCounterpartyAddress),counterpartyOccupation:str(c.saleCounterpartyOccupation),
        verification:'',unitPrice:null,recordedTotal:number(source.salePrice),purchaseAmount:null,shipping:null,total:number(source.salePrice),amountBasis:'販売価格',transactionKey:'',market:str(source.market),issues:[]};
      row.issues=missing(row);
      // Generic explanations belong in the sheet introduction, not one warning per sale.
      rows.push(row);
    } else if(source.saleEndDate && !saleDate) issue('販売終了日の形式が不正のため払出しの対象年を判定できません。',str(source.saleEndDate));
  }
  rows.sort((a,b)=>a.date.localeCompare(b.date,'ja')||a.managementNumber.localeCompare(b.managementNumber,'ja')||a.direction.localeCompare(b.direction,'ja')||a.inventoryId.localeCompare(b.inventoryId,'ja'));
  const groups=[...transactions.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.key.localeCompare(b.key));
  const initialDays=groupLedgerBySupplierDay(rows,groups),excludedIds=new Set<string>();
  const exclusions:UsedGoodsLedger['exclusions']=[];
  // Unknown suppliers cannot establish separate purchase boundaries. Count their
  // same-day rows together for this threshold so cheap units cannot evade it.
  const unknownDateAmounts=new Map<string,number|null>();
  for(const g of initialDays.filter(g=>!g.counterpartyName))unknownDateAmounts.set(g.date,sum([unknownDateAmounts.has(g.date)?unknownDateAmounts.get(g.date)!:0,g.total]));
  for(const g of initialDays){
    if(g.total===null||g.total>=10000)continue;
    for(const r of rows.filter(r=>r.direction==='受入れ'&&supplierDayKey(r)===g.key)){
      const original=byId.get(r.inventoryId)!;
      const unknownDayTotal=unknownDateAmounts.get(r.date);
      if(hasRecordedLedgerEntry(original)||!ordinaryFurnitureForLedger(original)||!r.counterpartyName&&(unknownDayTotal==null||unknownDayTotal>=10000))continue;
      // A missing/zero current count must never turn an unknown purchase into a
      // low-value transaction; only actual zero price or a positive quantity qualify.
      if(!(r.quantity!==null&&r.quantity>0)&&r.unitPrice!==0)continue;
      excludedIds.add(r.inventoryId);exclusions.push({inventoryId:r.inventoryId,managementNumber:r.managementNumber,date:r.date,reason:'取引総額1万円未満・古物情報未記入の家具類（台帳出力のみ除外）'});
    }
  }
  const finalRows=rows.filter(r=>r.direction!=='受入れ'||!excludedIds.has(r.inventoryId));
  const retainedKeys=new Set(finalRows.filter(r=>r.direction==='受入れ').map(r=>r.transactionKey));
  const finalGroups=groups.filter(g=>retainedKeys.has(g.key));
  for(const row of finalRows) if(row.issues.length) issues.push({inventoryId:row.inventoryId,managementNumber:row.managementNumber,name:row.name,date:row.date,message:`${row.direction}：${row.issues.join('／')}`});
  const supplierDays=excludedIds.size?groupLedgerBySupplierDay(finalRows,finalGroups):initialDays;
  for(const group of supplierDays)if(group.issues.length)issues.push({inventoryId:'',managementNumber:'日次集計',name:group.counterpartyName,date:group.date,message:group.issues.join('／')});
  return {year,generatedAt,rows:finalRows,transactions:finalGroups,supplierDays,issues,omittedSplits,omittedLowValue:exclusions.length,exclusions};
}

/** Summarize a supplier's day while keeping every product in the detail sheet.
 * A stored daily total/transaction total is a total, never a per-product amount.
 */
export function groupLedgerBySupplierDay(rows:UsedGoodsLedgerRow[],transactions:LedgerTransaction[]):LedgerSupplierDay[] {
  const buckets=new Map<string,UsedGoodsLedgerRow[]>(),byTransaction=new Map(transactions.map(t=>[t.key,t]));
  const normalizeSupplier=supplierName;
  for(const row of rows.filter(r=>r.direction==='受入れ')) {
    const key=supplierDayKey(row);
    buckets.set(key,[...(buckets.get(key)??[]),row]);
  }
  const unique=(values:string[])=>[...new Set(values.filter(Boolean))];
  return [...buckets.entries()].map(([key,items])=>{
    const first=items[0],issues:string[]=[];
    const text=(field:keyof UsedGoodsLedgerRow)=>unique(items.map(r=>str(r[field]))).join('\n');
    const quantity=sum(items.map(r=>r.quantity));
    let purchaseAmount:number|null=null,shipping:number|null=sum(items.map(r=>r.shipping)),total:number|null=null,amountBasis='購入金額未確定';
    const allImported=items.every(r=>r.transactionKey&&byTransaction.has(r.transactionKey));
    if(allImported) {
      const groups=unique(items.map(r=>r.transactionKey)).map(k=>byTransaction.get(k)!);
      const consistent=groups.every(g=>!g.issues.length&&g.date===first.date&&normalizeSupplier(g.counterpartyName)===normalizeSupplier(first.counterpartyName));
      total=consistent&&groups.every(g=>g.total!==null)?groups.reduce((s,g)=>s+g.total!,0):null;
      purchaseAmount=consistent?sum(groups.map(g=>g.purchaseAmount)):null;
      shipping=consistent?sum(groups.map(g=>g.shipping)):null;
      amountBasis='仕入取引の確定購入金額＋送料（注文・開催日ごとに1回）';issues.push(...unique(groups.flatMap(g=>g.issues)));
    }else{
      const totals=[...new Set(items.map(r=>r.recordedTotal).filter((v):v is number=>v!==null))];
      if(totals.length===1){
        // Yahoo batch daily totals already include shipping. A mixed legacy group cannot
        // safely assign that shipping to each product; preserve the recorded total once.
        if(items.some(r=>r.transactionKey.startsWith('YAHOO:'))){
          total=totals[0];shipping=null;amountBasis='送料込みの登録済み日次合計（重複加算なし）';
          issues.push('ヤフオク取込と元記録が混在しています。送料内訳・重複の有無を確認してください。');
        }else{
          purchaseAmount=totals[0];total=sum([purchaseAmount,shipping]);amountBasis='登録済みの購入日次合計を1回＋各商品の送料';
        }
      }
      else if(totals.length>1){amountBasis='日次合計が不一致';issues.push('同じ日・仕入先に異なる日次合計があります。原票を確認してください。');}
      if(totals.length===0&&items.every(r=>!r.transactionKey)){
        const amounts:(number|null)[]=[],seenMemos=new Set<string>();
        for(const r of items){
          if(r.memoKey&&r.memoAmount!==undefined){
            if(!seenMemos.has(r.memoKey)){
              const members=items.filter(item=>item.memoKey===r.memoKey),minimum=members.reduce((n,item)=>n+(item.memoMinimumQuantity||1),0);
              if(minimum>(r.memoQuantity||0)){amounts.push(null);issues.push(`備考の仕入数量を関連在庫の数量が超えています：${members.map(m=>m.managementNumber).join('、')}`);}
              else amounts.push(r.memoAmount);
              seenMemos.add(r.memoKey);
            }
          }else amounts.push(r.purchaseAmount);
        }
        purchaseAmount=sum(amounts);total=sum([purchaseAmount,shipping]);
        amountBasis=seenMemos.size?'備考の仕入合計と購入価格を照合。同じ仕入れの合計は1回＋送料':'商品別の仕入数量・購入金額が確定する記録を合計＋送料';
      }
      if(items.some(r=>r.transactionKey)&&!items.some(r=>r.transactionKey.startsWith('YAHOO:')))issues.push('取込データと手動登録が混在しています。仕入れの重複と日次合計を確認してください。');
    }
    if(total===null)issues.push(`在庫・備考を照合しても金額内訳が確定しない記録：${items.filter(r=>r.purchaseAmount===null&&!r.memoKey).map(r=>`${r.managementNumber}（${r.amountBasis}）`).join('、')||amountBasis}。空欄の購入金額を0円としていません。`);
    if(quantity===null)issues.push('在庫の数量欄に不正な値があります。');
    for(const field of ['counterpartyAddress','counterpartyOccupation','verification'] as const)if(unique(items.map(r=>r[field])).length>1)issues.push(`${field==='counterpartyAddress'?'相手方住所':field==='verification'?'本人確認方法':'職業'}に複数の記録があります。明細を確認してください。`);
    if(unidentifiedSupplier(normalizeSupplier(first.counterpartyName)))issues.push('実際の仕入先名が未記録、または販売サイト名のみのため、他の商品とはまとめていません。');
    return {key,inventoryIds:items.map(r=>r.inventoryId),date:first.date,counterpartyName:first.counterpartyName,counterpartyAddress:text('counterpartyAddress'),counterpartyOccupation:text('counterpartyOccupation'),verification:text('verification'),transactionType:text('transactionType'),itemTypes:unique(items.map(r=>r.itemType)).join('・'),references:items.map(r=>r.managementNumber).join('\n'),products:items.length,quantity,purchaseAmount,shipping,total,amountBasis,issues};
  // Export references must not change with the server/browser default locale.
  // The key also orders different unknown suppliers sharing a blank display name.
  }).sort((a,b)=>a.date.localeCompare(b.date,'ja')||a.counterpartyName.localeCompare(b.counterpartyName,'ja')||a.key.localeCompare(b.key,'ja'));
}
