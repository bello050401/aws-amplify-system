import {acquisitionUnitPrice} from '../purchaseCost';
import { parseCustomFields } from '../customFieldsCodecCore';
import { effectiveListThumbnailKey, normalizeImageRecord, resolveTopImage, type RawInventoryImage } from '../imageTypes';
import { procurementPurchasePrice } from '../../procurement/pricing';
import { lotQuantity } from '../../procurement/lotQuantity';
import { sourceDay } from './period';
import { UNKNOWN, type AcquisitionLot, type AnalysisSource, type Band, type Evidence, type MetadataRow, type ProductCategory } from './types';

type Fields = Record<string, unknown>;

export function fields(value: unknown): Fields | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Fields : null;
}

export function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 256 ? value : null;
}

export function integer(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : null;
}

export function nonnegative(value: unknown): number | null {
  const number = integer(value);
  return number !== null && number >= 0 ? number : null;
}

export function positive(value: unknown): number | null {
  const number = integer(value);
  return number !== null && number > 0 ? number : null;
}

export function hasEvidence(value: Evidence | null | undefined): boolean {
  return !!(text(value?.source) && text(value?.recordId));
}

export function sourceKey(source: string, sourceRecordId: string): string {
  return encodeURIComponent(source) + ':' + encodeURIComponent(sourceRecordId);
}

export function quantityBand(quantity: number | null): Band {
  if (quantity === null || quantity < 1) return 'unknown';
  if (quantity === 1) return '1';
  if (quantity <= 3) return '2-3';
  if (quantity <= 8) return '4-8';
  return '9+';
}

export function quantityClass(quantity: number | null): 'single' | 'multiple' | 'unknown' {
  const band = quantityBand(quantity);
  return band === 'unknown' ? 'unknown' : band === '1' ? 'single' : 'multiple';
}

export function productCategories(rows: readonly MetadataRow[]) {
  const taxonomy = rows.filter(row => row.value.type === 'taxonomy');
  if (taxonomy.length > 1) throw new Error('DUPLICATE_ANALYSIS_TAXONOMY');
  const value = taxonomy[0]?.value;
  const byId = new Map<string, ProductCategory>();
  if (value?.type === 'taxonomy') {
    for (const category of value.categories) {
      if (!text(category.id) || !text(category.label) || category.id === UNKNOWN || byId.has(category.id)) {
        throw new Error('INVALID_ANALYSIS_CATEGORY');
      }
      byId.set(category.id, category);
    }
  }
  const canonical = new Map<string, string>();
  for (const category of byId.values()) {
    const path = new Set<string>();
    let current = category;
    while (current.mergedInto) {
      if (path.has(current.id)) throw new Error('CYCLIC_ANALYSIS_CATEGORY');
      path.add(current.id);
      const next = byId.get(current.mergedInto);
      if (!next) throw new Error('MISSING_ANALYSIS_CATEGORY');
      current = next;
    }
    canonical.set(category.id, current.id);
  }
  return {
    categories: [...byId.values()].filter(category => !category.mergedInto),
    canonical: (id: string | null | undefined) => canonical.get(id ?? '') ?? UNKNOWN,
  };
}

export function readSources(rows: readonly AnalysisSource[]) {
  const byId = new Map<string, AnalysisSource>();
  const custom = new Map<string, Fields>();
  const parents = new Map<string, string | null>();
  const mutations = new Map<string, string[]>();
  for (const row of rows) {
    if (byId.has(row.id)) throw new Error('DUPLICATE_ANALYSIS_INVENTORY');
    byId.set(row.id, row);
    const payload = parseCustomFields(row.customFields) ?? {};
    custom.set(row.id, payload);
    if (!Object.hasOwn(payload, '__belloStockSplit')) continue;
    const split = fields(payload.__belloStockSplit);
    const parent = text(split?.sourceInventoryId);
    const mutation = text(split?.mutationId);
    if (!parent || !mutation || (split?.operation !== 'STOCK_SPLIT' && split?.operation !== 'SOLD_OUT')) {
      parents.set(row.id, null);
      continue;
    }
    parents.set(row.id, parent);
    const key = JSON.stringify([parent, split.operation, mutation]);
    const siblings = mutations.get(key) ?? [];
    siblings.push(row.id);
    mutations.set(key, siblings);
  }
  for (const siblings of mutations.values()) {
    if (siblings.length > 1) siblings.forEach(id => parents.set(id, null));
  }

  const roots = new Map<string, string | null>();
  for (const id of byId.keys()) {
    const path = new Set<string>();
    let current: string | null = id;
    while (current !== null && byId.has(current) && !roots.has(current) && !path.has(current)) {
      path.add(current);
      if (!parents.has(current)) break;
      current = parents.get(current) ?? null;
    }
    const root = current !== null && byId.has(current)
      ? roots.get(current) ?? (parents.has(current) ? null : current)
      : null;
    for (const member of path) roots.set(member, root);
  }
  return { byId, custom, roots };
}

function rawImage(value: unknown): value is RawInventoryImage {
  const image = fields(value);
  return typeof image?.storageKey === 'string' && typeof image.sortOrder === 'number';
}

function inventoryImageKey(value: string): boolean {
  return value.startsWith('inventory/') && !value.includes('..') && value.length <= 1024;
}

export function imageReference(row: AnalysisSource): string | null {
  if (!Array.isArray(row.images)) return null;
  const top = resolveTopImage(row.images.filter(rawImage).map(normalizeImageRecord));
  if (!top) return null;
  const key = effectiveListThumbnailKey(top);
  if (typeof key === 'string' && inventoryImageKey(key)) return key;
  return inventoryImageKey(top.storageKey) ? top.storageKey : null;
}

export interface ImportedLot extends AcquisitionLot {
  sourceDate: string;
}

function restageCost(record: Fields, quantity: number | null): number | null {
  const hammerPrice = positive(record.hammerPrice);
  if (!hammerPrice || !quantity || typeof record.isBundle !== 'boolean') return null;
  const hammerTotal = record.isBundle ? hammerPrice : hammerPrice * quantity;
  if (!Number.isSafeInteger(hammerTotal)) return null;
  try { return procurementPurchasePrice('RESTAGE', hammerTotal); }
  catch { return null; }
}

export function importedLot(row: AnalysisSource, custom: Fields, asOf: string): ImportedLot | null {
  const records = [
    ['RESTAGE', fields(custom.__restageImport)],
    ['YAHOO_PURCHASE', fields(custom.__yahooPurchaseImport)],
    ['TREFAC', fields(custom.__trefacImport)],
  ] as const;
  const matching = records.filter(([, record]) => record !== null);
  if (matching.length !== 1) return null;
  const [provider, entry] = matching[0];
  const record = entry!;
  const id = text(provider === 'YAHOO_PURCHASE' ? record.auctionId : record.goodsId);
  const account = text(record.account);
  const sourceDate = (provider === 'TREFAC' ? text(record.soldAt) : null) ?? text(record.date) ?? row.transactionDate;
  const date = sourceDay(sourceDate, asOf);
  if (!id || !sourceDate || !date || (provider === 'TREFAC' && !account)) return null;

  const source = provider === 'TREFAC' ? 'TREFAC#' + account : provider;
  const sourceRecordId = provider === 'RESTAGE' ? date + '#' + id : id;
  const quantity = positive(record.quantity);
  const itemTotal = nonnegative(record.itemTotal);
  const shipping = nonnegative(record.shipping);
  if(provider==='YAHOO_PURCHASE'&&/山分け|共同購入|共同仕入/.test(receiptMemo(row)))return null;
  const yahooCost = itemTotal !== null && shipping !== null ? nonnegative(itemTotal + shipping) : null;
  const purchaseTotal = provider === 'RESTAGE' ? restageCost(record, quantity)
    : provider === 'TREFAC' ? nonnegative(record.purchaseTotal) : yahooCost;
  const freight=row.shippingCost==null?0:nonnegative(row.shippingCost);
  // Yahoo itemTotal + shipping already includes freight. Do not add it twice.
  const costTotal=provider==='YAHOO_PURCHASE'?purchaseTotal:purchaseTotal===null||freight===null?null:nonnegative(purchaseTotal+freight);
  return {
    type: 'lot', id: sourceKey(source, sourceRecordId), source, sourceRecordId, state: 'confirmed',
    date, sourceDate, quantity, costTotal, categoryId: null, kindId: null, merchandise: true,
    operation: 'acquisition', originalLotId: null,
  };
}

/** Recover only the exact receipt format written by our importer. Never infer
 * pieces from current stock, a title alone, or a rounded purchase unit price. */
export function legacyRestageLot(row:AnalysisSource, custom:Fields, asOf:string):ImportedLot|null {
  if (['__restageImport','__yahooPurchaseImport','__trefacImport'].some(key=>Object.hasOwn(custom,key))) return null;
  const memo=[...new Set([row.adminMemo,row.note].filter((v):v is string=>typeof v==='string'&&v.length>0).map(v=>v.normalize('NFKC')))].join('\n');
  const id=[...memo.matchAll(/リステージ 商品ID:(\d+) 出品番号:/g)];
  const receipt=[...memo.matchAll(/開催日:(\d{4}-\d{2}-\d{2})\/落札価格:([\d,]+)円\/表示数量:([^\r\n]+)/g)];
  if(id.length!==1 || receipt.length!==1) return null;
  const date=sourceDay(receipt[0][1],asOf);
  if(!date || row.transactionDate && sourceDay(row.transactionDate,asOf)!==date) return null;
  try {
    const hammerPrice=Number(receipt[0][2].replaceAll(',',''));
    const divisor=memo.match(/購入単価:([\d,]+)×1\.188÷(\d+)\(1円未満四捨五入\)/);
    const parsed=divisor && /^1山$/.test(receipt[0][3].trim()) && Number(divisor[1].replaceAll(',',''))===hammerPrice
      ? {quantity:positive(Number(divisor[2])),isBundle:true} : lotQuantity('',receipt[0][3]);
    const {quantity,isBundle}=parsed;
    const purchaseTotal=restageCost({hammerPrice,isBundle},quantity), freight=row.shippingCost==null?0:nonnegative(row.shippingCost);
    const costTotal=purchaseTotal===null||freight===null?null:nonnegative(purchaseTotal+freight);
    if(costTotal===null) return null;
    const sourceRecordId=date+'#'+id[0][1];
    return {type:'lot',id:sourceKey('RESTAGE',sourceRecordId),source:'RESTAGE',sourceRecordId,state:'confirmed',date,sourceDate:date,quantity,costTotal,categoryId:null,kindId:null,merchandise:true,operation:'acquisition',originalLotId:null};
  } catch {return null;}
}

function receiptMemo(row:AnalysisSource):string {
  return [...new Set([row.adminMemo,row.note].filter((v):v is string=>typeof v==='string'&&v.length>0).map(v=>v.normalize('NFKC')))].join('\n');
}

/** Exact importer receipts only. Money and acquired quantity are corroborated;
 * remaining stock and product names never supply acquisition evidence. */
export function legacyPurchaseLot(row:AnalysisSource,custom:Fields,asOf:string):AcquisitionLot|null {
  if(['__restageImport','__yahooPurchaseImport','__trefacImport'].some(k=>Object.hasOwn(custom,k)))return null;
  if(row.transactionType?.trim() && row.transactionType.trim()!=='買受')return null;
  const date=sourceDay(row.transactionDate,asOf),memo=receiptMemo(row);
  if(!date)return null;
  const number=(v:string)=>nonnegative(Number(v.replaceAll(',','')));
  const one=(pattern:RegExp)=>{const m=[...memo.matchAll(pattern)];return m.length===1?m[0]:null;};
  const make=(source:string,sourceRecordId:string,quantity:number,costTotal:number):AcquisitionLot=>({type:'lot',id:sourceKey(source,sourceRecordId),source,sourceRecordId,state:'confirmed',date,quantity,costTotal,categoryId:null,kindId:null,merchandise:true,operation:'acquisition',originalLotId:null});
  // A receipt number and balanced gross, charges and quantity are required.
  const entry=typeof custom.entryMemo==='string'?custom.entryMemo.normalize('NFKC'):'';
  const payment=entry.match(/^ヤフオク仕入れ\s+オークションID\s+([a-z]?\d{9,15})\s+(?:支払い金額\(※\)\s*:\s*|かんたん決済\s*)([\d,]+)\s*円$/);
  if(payment&&row.transactionType==='買受'&&!row.shippingCost&&row.dailyPurchaseTotal==null&&!/共同|山分け|返品|取消|暫定/.test(memo)){
    const amount=number(payment[2]),qty=positive(row.purchaseQuantity),unit=positive(acquisitionUnitPrice(row));
    if(amount&&unit&&qty&&amount===qty*unit)return make('YAHOO_PURCHASE',payment[1],qty,amount);
  }
  const orderLine=one(/^注文商品番号:([A-Z0-9-]+)\/元商品番号:(\d+)\/管理番号:([A-Z0-9-]+)/gm);
  const bundle=one(/ラウンジチェア(\d+)脚\+テーブル(\d+)台を合計([\d,]+)円\(税込・商品([\d,]+)円\+送料([\d,]+)円\)で購入/g);
  if(orderLine&&bundle&&row.transactionType==='買受'&&memo.includes('購入日:'+date)&&entry.includes('注文メール画像')&&row.counterpartyName&&!row.shippingCost&&row.dailyPurchaseTotal==null){
    const [chairs,tables,total,base,shipping]=bundle.slice(1).map(v=>Number(v.replaceAll(',','')));
    if(positive(chairs)&&positive(tables)&&positive(total)&&base+shipping===total)
      return make('ORDER_RECEIPT',row.counterpartyName+'#'+orderLine[1]+'#'+orderLine[2],chairs+tables,total);
  }
  const confirmed=entry.match(/^見積書([A-Z0-9-]+)\((\d{4}-\d{2}-\d{2})\)とユーザーの訂正指示を確認/);
  if(confirmed&&confirmed[2]===date&&memo.includes('購入日:'+date)&&row.transactionType==='買受'&&row.shippingCost===0&&row.dailyPurchaseTotal==null&&row.counterpartyName){
    const product=memo.match(/商品番号(\d+)/);
    const detail=memo.match(/(?:今回仕入れ|購入数量):(\d+)(?:台|脚)[^\n]*?購入単価([\d,]+)円(?:\(税込\))?、(?:購入|商品)合計([\d,]+)円/);
    if(product&&detail){
      const [qty,unit,total]=detail.slice(1).map(v=>Number(v.replaceAll(',','')));
      if(qty===row.purchaseQuantity&&unit===acquisitionUnitPrice(row)&&qty*unit===total&&positive(total))
        return make('ORDER_RECEIPT',row.counterpartyName+'#'+confirmed[1]+'#'+product[1],qty,total);
    }
  }
  const slip=entry.match(/^(\d{4}\/\d{1,2}\/\d{1,2}) [^。]+。LOT(\d+)\/管理コード[\w-]+\/精算書伝票番号(\d+)。落札額\(税込\)([\d,]+)円\+落札歩銭([\d,]+)円\+参加料([\d,]+)円=([\d,]+)円。[^。]*数量(\d+)点、1点原価([\d,]+)円/);
  if(slip&&slip[1].replaceAll('/','-')===date&&row.transactionType==='買受'&&!row.shippingCost&&row.counterpartyName?.includes('バッタヤ')){
    const [hammer,fee,participation,total,count,unit]=slip.slice(4).map(v=>Number(v.replaceAll(',','')));
    if(hammer+fee+participation===total&&count*unit===total&&row.dailyPurchaseTotal===total&&row.purchaseQuantity===count&&positive(count)&&positive(total))
      return make('AUCTION_SETTLEMENT',slip[3]+'#'+slip[2],count,total);
  }
  const marketId=row.counterpartyName?.normalize('NFKC').match(/^メルカリ\s*id\s*(m\d{9,15})$/i);
  const discount=entry.match(/^商品代金([\d,]+)円、値引き([\d,]+)円。送料込み\(出品者負担\)。$/);
  if(marketId&&discount&&row.transactionType==='買受'&&row.purchaseQuantity===1&&row.shippingCost===0&&row.dailyPurchaseTotal==null){
    const paid=Number(discount[1].replaceAll(',',''))-Number(discount[2].replaceAll(',',''));
    if(positive(paid)&&paid===acquisitionUnitPrice(row))return make('MERCARI_PURCHASE',marketId[1],1,paid);
  }
  const store=memo.match(/^(\d{4}\/\d{2}\/\d{2}) ([^。\n]+)にて1点仕入れ。税込([\d,]+)円\(レシート税抜([\d,]+)円、消費税([\d,]+)円\)。店頭値札:([^。\n]+)。/m);
  if(store&&row.counterpartyName?.startsWith(store[2])&&date===store[1].replaceAll('/','-')&&row.purchaseQuantity===1&&row.transactionType==='買受'&&!row.shippingCost&&row.dailyPurchaseTotal==null){
    const [paid,net,tax]=store.slice(3,6).map(v=>Number(v.replaceAll(',','')));
    if(paid===net+tax&&positive(paid)&&paid===acquisitionUnitPrice(row))return make('SHOP_RECEIPT',date+'#'+store[2]+'#'+store[6],1,paid);
  }
  const trefac=one(/トレファク 商品ID:(\d+) 出品番号:\d+/g);
  if(trefac) {
    const at=one(/落札日時:([^\s]+)/g),detail=one(/落札単価:([\d,]+)円\/落札数量:(\d+)組\/1組:(\d+)点/g);
    const total=one(/仕入れ合計:([\d,]+)円\(落札額×1\.21\)/g),unit=one(/購入単価:([\d,]+)円\(点数で割り、四捨五入\)/g);
    if(!at||sourceDay(at[1],asOf)!==date||!detail||!total||!unit)return null;
    const hammer=number(detail[1]),sets=positive(Number(detail[2])),pieces=positive(Number(detail[3]));
    const amount=number(total[1]),price=number(unit[1]);
    if(hammer===null||!sets||!pieces||amount===null||price===null)return null;
    try {
      if(procurementPurchasePrice('TREFAC',hammer*sets)!==amount||procurementPurchasePrice('TREFAC',hammer,pieces,true)!==price||nonnegative(acquisitionUnitPrice(row))!==price)return null;
      const quantity=positive(sets*pieces),freight=row.shippingCost==null?0:nonnegative(row.shippingCost);
      if(!quantity||freight===null)return null;
      return make('TREFAC_LEGACY',date+'#'+trefac[1]+'#'+at[1],quantity,amount+freight);
    }catch{return null;}
  }
  const yahoo=one(/ヤフオク仕入れ \/ オークションID:([a-z]\d{6,15}|\d{9,15})/g);
  if(yahoo) {
    const amounts=one(/商品合計\(税込\) ([\d,]+)円 \/ 送料配分 ([\d,]+)円/g);
    const quantity=positive(row.purchaseQuantity),unit=nonnegative(acquisitionUnitPrice(row));
    const declaredPurchase=row.transactionType?.trim()==='買受'||(!row.transactionType?.trim()&&/^取引区分:\s*買受\s*$/m.test(memo));
    const memoDaily=one(/^その日の仕入れ合計金額\(他商品含む\):\s*([\d,]+)円\s*$/gm);
    const ledgerTotal=row.dailyPurchaseTotal??(memoDaily?number(memoDaily[1]):null);
    if(!amounts||!quantity||unit===null||!declaredPurchase)return null;
    const item=number(amounts[1]),shipping=number(amounts[2]);
    if(item===null||shipping===null)return null;
    const amount=nonnegative(item+shipping);
    // This receipt has no quantity of its own: require two independent ledger
    // checks. Bundled/day-wide quantities and rounded ambiguous totals fail.
    if(amount===null||ledgerTotal!==amount||memoDaily&&number(memoDaily[1])!==amount||unit*quantity!==amount||row.shippingCost!=null&&row.shippingCost!==shipping)return null;
    return make('YAHOO_PURCHASE',yahoo[1],quantity,amount);
  }
  // Explicit order-line receipt, on a dated order with a source order/item
  // identity. Bundle and split rows share the original line, and rounded
  // shipping allocations must never be multiplied back into a false total.
  const order=one(/^注文番号:\s*([A-Za-z0-9_-]+)\s*$/gm),
    orderDate=one(/^注文日:\s*(\d{4})[-年](\d{1,2})[-月](\d{1,2})日?\s*$/gm),
    site=one(/^購入元サイト:\s*([A-Za-z0-9.-]+)\s*$/gm),
    product=one(/^商品番号:\s*([A-Za-z0-9_-]+)\s*$/gm);
  if(order&&orderDate&&site&&product) {
    const line=one(/^([^\d\r\n、。]+)(\d+)点、税込商品単価([\d,]+)円、商品代小計([\d,]+)円。/gm);
    const allocated=one(/送料欄([\d,]+)円は([^\d\r\n、。]+)(\d+)点分の合計/g);
    const total=one(/([^。\d\r\n、]+)(\d+)点の送料込合計([\d,]+)円/g);
    const orderDay=orderDate[1]+'-'+orderDate[2].padStart(2,'0')+'-'+orderDate[3].padStart(2,'0');
    if(orderDay===date&&line&&allocated&&total&&line[1]===allocated[2]&&line[1]===total[1]) {
      const qty=positive(Number(line[2])),unit=number(line[3]),subtotal=number(line[4]),freight=number(allocated[1]),paid=number(total[3]);
      const recorded=nonnegative(acquisitionUnitPrice(row));
      if(qty&&unit!==null&&subtotal!==null&&freight!==null&&paid!==null&&qty===Number(allocated[3])&&qty===Number(total[2])&&unit*qty===subtotal&&subtotal+freight===paid&&
        (recorded===unit||recorded===subtotal)&&
        (row.shippingCost===freight||recorded===unit&&row.shippingCost===Math.round(freight/qty))&&
        (row.purchaseQuantity==null||row.purchaseQuantity===qty)&&
        (row.dailyPurchaseTotal==null||row.dailyPurchaseTotal===paid))
        return make('ORDER_RECEIPT',site[1].toLowerCase()+'#'+order[1]+'#'+product[1],qty,paid);
    }
    return null;
  }
  // Dated card receipt with explicit payment, tax and item identifier.
  const card=one(/(\d{4})\/(\d{1,2})\/(\d{1,2})\s+\d{1,2}:\d{2}購入。税込([\d,]+)円\(内消費税([\d,]+)円\)、クレジットカード決済。領収書番号\s*([A-Za-z0-9_-]+)。仕入先商品番号\s*([A-Za-z0-9_-]+)。/g);
  if(card) {
    const amount=number(card[4]),tax=number(card[5]),issuer=row.counterpartyName?.normalize('NFKC').trim();
    if(issuer&&date===card[1]+'-'+card[2].padStart(2,'0')+'-'+card[3].padStart(2,'0')&&amount!==null&&tax!==null&&tax<=amount&&row.transactionType?.trim()==='買受'&&row.purchaseQuantity===1&&nonnegative(acquisitionUnitPrice(row))===amount&&(row.shippingCost==null||row.shippingCost===0)&&(row.dailyPurchaseTotal==null||row.dailyPurchaseTotal===amount))
      return make('CARD_RECEIPT',issuer+'#'+card[6]+'#'+card[7],1,amount);
    return null;
  }
  // User-entered marketplace receipts are accepted only with an original item
  // ID, explicit purchase date, net payment and seller-paid shipping. A listing
  // price, planned collection, or current quantity cannot satisfy this contract.
  if(/メルカリ/.test(memo+'\n'+(row.counterpartyName??''))) {
    const id=one(/商品ID\s*[:：]?\s*(m\d{6,20})(?!\d)/g);
    const at=one(/購入日時\s*[:：]?\s*(\d{4})[\/年-](\d{1,2})[\/月-](\d{1,2})日?(?!\d)/g);
    const equation=one(/(?:商品代金\s*)?([\d,]+)\s*円?\s*[-−ー]\s*(?:値引き\s*)?([\d,]+)\s*円?\s*=\s*(?:仕入額\s*)?([\d,]+)\s*円/g);
    const paid=one(/(?:支払(?:い)?金額|購入金額)\s*[:：]?\s*([\d,]+)\s*円/g);
    if(!id||!at||(!equation&&!paid)||row.transactionType?.trim()!=='買受'||row.purchaseQuantity!==1||row.shippingCost!==0||!/送料込(?:み)?|出品者負担/.test(memo))return null;
    if(`${at[1]}-${at[2].padStart(2,'0')}-${at[3].padStart(2,'0')}`!==date)return null;
    const amount=equation?number(equation[3]):number(paid![1]);
    if(amount===null||paid&&number(paid[1])!==amount)return null;
    if(equation) {
      const gross=number(equation[1]),discount=number(equation[2]);
      if(gross===null||discount===null||gross-discount!==amount)return null;
    }
    if(nonnegative(acquisitionUnitPrice(row))!==amount||row.dailyPurchaseTotal!=null&&row.dailyPurchaseTotal!==amount)return null;
    return make('MERCARI_PURCHASE',id[1],1,amount);
  }
  return null;
}

/** Resolve account-less Trefac receipts only against a unique dated original.
 * Multiple accounts are not interchangeable. Conflicting money stays attached
 * to the original ID so downstream reconciliation can expose the conflict. */
export function acquisitionSources(rows:readonly AnalysisSource[],asOf:string) {
  const customs=readSources(rows).custom;
  const lots=new Map(rows.map(row=>[row.id,importedLot(row,customs.get(row.id)!,asOf)??legacyRestageLot(row,customs.get(row.id)!,asOf)??legacyPurchaseLot(row,customs.get(row.id)!,asOf)]));
  for(const [id,lot] of lots)if(lot?.source==='TREFAC_LEGACY') {
    const goodsId=lot.sourceRecordId.split('#')[1];
    const candidates=new Map([...lots.values()].filter((v):v is AcquisitionLot=>!!v&&v.source.startsWith('TREFAC#')&&v.sourceRecordId===goodsId&&v.date===lot.date).map(v=>[v.id,v]));
    if(candidates.size===1){const original=[...candidates.values()][0];lots.set(id,{...lot,id:original.id,source:original.source,sourceRecordId:original.sourceRecordId});}
    else if(candidates.size>1)lots.set(id,null);
  }
  return lots;
}


/** Manual purchase facts require the original acquired quantity, never remaining stock. */
export function manualAcquisitionLot(row:AnalysisSource,custom:Fields,asOf:string):AcquisitionLot|null {
  if (['__restageImport','__yahooPurchaseImport','__trefacImport'].some(key=>Object.hasOwn(custom,key)) || row.transactionType?.trim()!=='買受') return null;
  if(/ヤフオク仕入れ|見積書|精算書伝票番号|注文メール画像|商品代金/.test(String(custom.entryMemo??''))||
    /注文商品番号|レシート|山分け|共同購入|共同仕入|暫定/.test(receiptMemo(row)))return null;
  // A malformed or ambiguous importer receipt must not fall back to manual math.
  if(/トレファク 商品ID:|ヤフオク仕入れ \/ オークションID:|リステージ 商品ID:|領収書番号\s*|注文番号\s*:|メルカリ購入|商品ID\s*[:：]?\s*m\d{6,20}/.test(receiptMemo(row)))return null;
  const date=sourceDay(row.transactionDate,asOf);
  if (!date) return null;
  const source=row.sourceSystem?.trim() && row.sourceInventoryId?.trim() ? row.sourceSystem.trim() : 'BELLO_MANUAL';
  const sourceRecordId=source==='BELLO_MANUAL' ? row.id : row.sourceInventoryId!.trim();
  // ZAICO's ledger quantity and daily total describe a supplier-day, not a SKU.
  const quantity=row.dailyPurchaseTotal!=null || row.sourceSystem?.trim()==='ZAICO' || /リステージ|トレファク(?:業者|ライブネット|オークション)/.test(row.counterpartyName??'') ? null : positive(row.purchaseQuantity),unit=nonnegative(acquisitionUnitPrice(row));
  const freight=row.shippingCost==null?0:nonnegative(row.shippingCost);
  const costTotal=quantity!==null&&unit!==null&&freight!==null ? nonnegative(quantity*unit+freight) : null;
  return {type:'lot',id:sourceKey(source,sourceRecordId),source,sourceRecordId,state:'confirmed',date,quantity,costTotal,categoryId:null,kindId:null,merchandise:true,operation:'acquisition',originalLotId:null};
}
