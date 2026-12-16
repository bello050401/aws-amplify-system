import {parseCustomFields} from '../customFieldsCodecCore.ts';
import {wholesaleAmounts,isWholesaleMarket} from '../wholesaleAmounts.ts';
import {soldPurchaseCost,acquisitionUnitPrice} from '../purchaseCost.ts';
import {classifyCategory,analyzePurchases} from '../../../components/sales/turnover/turnover-stats.js';

const retail = new Set(['ヤフオク','メルカリ','メルカリSHOP','ベイス','ラクマ','楽天','Yahooショッピング']);
const finalLabels = new Set(['発送完了','発送済み','売り切れ','出荷指示済','出荷指示済み']);
const outLabels = new Set(['破棄','廃棄','入金待ち','未入金','売り切れ 未入金','無償提供','事務所備品']);
const personMarker = /様|さま|さん|御中|予約者|担当者|お客|連絡先|〒|[\w.+-]+@[\w.-]+|\b0\d{1,4}[-( ]\d{1,4}[-) ]\d{3,4}\b|https?:\/\/|[都道府県].{1,10}[市区町村].{1,10}[丁目番地]/iu;
const natural = n => typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
const count = n => Number.isSafeInteger(n) && n > 0 ? n : null;
const money = (n, divisor = 1) => natural(n) === null ? null : n / divisor;
const positive = n => natural(n) > 0 ? n : null;
const clean = s => String(s || '').normalize('NFKC').trim();
const tally = (map,k) => { map[k]=(map[k] || 0)+1; };

function dateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(value+'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().startsWith(value) ? value : null;
}
export function titleBody(value) {
  return clean(value).split(/(?:関連(?:商品|ワード|語)?|検索(?:用|ワード)?|検)\s*[:：]/u)[0]
    .replace(/^(?:(?:[\s☆※]*【[^】]*】|[\s☆※]*《[^》]*》|\s*\[[^\]]*\])\s*)+/u,'').trim();
}
function safeName(value) {
  const title = titleBody(value);
  return !title || personMarker.test(title) || /(?:\S{1,12}専用(?:商品|出品|ページ)?(?:$|[\s/]))/.test(title) ? '商品名非表示' : title.slice(0,220);
}
export function chairPack(value) {
  const title=clean(value).split(/(?:関連(?:商品|ワード|語)?|検索(?:用|ワード)?|検)\s*[:：]/u)[0];
  const matches = new Set();
  // A remaining-stock annotation or seat count does not describe the quantity sold.
  for (const m of title.matchAll(/[【\[]([^】\]]*)[】\]]/gu)) {
    if (/在庫|残り|残数|販売可能/u.test(m[1])) continue;
    const q=m[1].match(/^\s*(?:合計|計|追加)?\s*([2-9]|1\d|20)\s*脚\s*(?:セット|まとめ|山|組|売り|[:：]|$)/u);
    if (q) matches.add(+q[1]);
  }
  const body=title.replace(/[【\[][^】\]]*[】\]]/gu,' ').replace(/(?:在庫|残数|残り|販売可能)\s*\d+\s*脚(?:セット)?/gu,' ');
  for (const m of body.matchAll(/(?<!\d)([2-9]|1\d|20)\s*脚\s*(?:セット|まとめ売り|山売り|組)/gu)) matches.add(+m[1]);
  return matches.size===1 ? [...matches][0] : 1;
}
export function compileBrands(entries) {
  const rows=[];
  const escape = value=>value.replace(/[.*+?^$\x7b\x7d()|[\]\\]/gu,'\\$&');
  for (const entry of entries) {
    const aliases=[...new Set(entry.map(clean).filter(Boolean))];
    for (const alias of aliases) {
      const key=escape(alias).replace(/\s+/g,'\\s*');
      if (alias.length<2) continue;
      rows.push({brand:aliases[0],length:alias.length,re:new RegExp((/^[a-z0-9]/i.test(alias)?'(?<![a-z0-9])':'')+key+(/[a-z0-9]$/i.test(alias)?'(?![a-z0-9])':''),'iu')});
    }
  }
  return rows.sort((a,b)=>b.length-a.length);
}
function wholesaleUnit(value, basis, captured, quantity) {
  if (basis==='total') return money(value,quantity);
  return basis==='unit' && count(captured) ? money(value) : null;
}
function indexMetadata(rows) {
  const inventory=new Map(), categories=new Map(), kinds=new Map();
  for (const item of rows) {
    const m=item?.value||item; if (!m || typeof m!=='object') continue;
    if (m.type==='inventory') inventory.set(m.inventoryId,m);
    if (m.type==='kind' && m.state==='confirmed') kinds.set(m.id,m);
    if (m.type==='taxonomy') for (const c of m.categories||[]) categories.set(c.id,c.label);
  }
  return {inventory,categories,kinds};
}
export function normalize(source,brandRules=[],classify=classifyCategory) {
  if (!Number.isFinite(Date.parse(source.extractedAt))) throw Error('読取日時が不明です');
  const asOf = new Date(Date.parse(source.extractedAt)+9*3600000).toISOString().slice(0,10);
  const workflows = new Map(source.Category.map(c=>[c.id,c.name]));
  const metadata=indexMetadata(source.Metadata||[]);
  const splitMutations=new Map(),duplicateSplits=new Set();
  for(const inventory of source.Inventory) {
    const split=parseCustomFields(inventory.customFields)?.__belloStockSplit;
    if(!split?.sourceInventoryId||!split?.mutationId)continue;
    const key=JSON.stringify([split.sourceInventoryId,split.operation,split.mutationId]);
    if(splitMutations.has(key)){duplicateSplits.add(inventory.id);duplicateSplits.add(splitMutations.get(key));}
    else splitMutations.set(key,inventory.id);
  }
  const records=[],purchaseRecords=[],seen=new Set(), coverage={sourceRows:source.Inventory.length,retainedRows:0,excluded:{},status:{},
    channel:{},quantityBasis:{},brandBasis:{},categoryBasis:{},fields:{},purchaseRange:[],saleRange:[]};
  const omit=reason=>tally(coverage.excluded,reason);
  for (const r of source.Inventory) {
    if (!r.id || seen.has(r.id)) throw Error('在庫IDに空欄または重複があります');
    seen.add(r.id);
    if (r.deletedAt || r.isDeleted || r.mergedIntoId || r.mergedIntoInventoryId || r.listingPartition==='MERGED') { omit('削除・統合'); continue; }
    const labels=[...new Set([r.categoryId,...(r.categoryIds||[])].filter(Boolean))].map(k=>workflows.get(k));
    const date=dateOnly(r.saleEndDate), purchase=dateOnly(r.transactionDate), saleStart=dateOnly(r.saleStartDate);
    const returned=labels.some(k=>typeof k==='string' && /^(?:返品|返品済み?|返却|返却済み?)$/.test(k)) ||
      typeof r.salePrice==='number' && r.salePrice<0 || typeof r.purchasePrice==='number' && r.purchasePrice<0;
    const exitType=labels.some(k=>k==='破棄'||k==='廃棄')?'disposal':labels.includes('無償提供')?'giveaway':null;
    const excludedSale=labels.some(k=>outLabels.has(k)) && !(exitType && date && date<=asOf && !labels.some(k=>['入金待ち','未入金','売り切れ 未入金','事務所備品'].includes(k)))
      ?exitType?'終了日未確認の廃棄・無償提供':'備品・入金待ち':exitType && positive(r.salePrice)?'処分区分と正の売価が矛盾':null;
    const saleDate=date && date<=asOf ? date : null;
    const purchaseDate=purchase && purchase<=asOf && (!saleDate || purchase<=saleDate) ? purchase : null;
    const purchaseDateIssue=purchaseDate?null:!r.transactionDate?'missing':!purchase?'invalid':purchase>asOf?'future':'after-sale';
    const isFinal=labels.some(k=>finalLabels.has(k)), remaining=count(r.quantity);
    const meta=metadata.inventory.get(r.id);
    let status='unknown';
    if (exitType && saleDate) status='closed';
    else if (saleDate && isFinal && (natural(r.salePrice)!==null || (r.salePrice==null && retail.has(r.market)))) status='sold';
    else if (!r.saleEndDate && !r.soldAt && !r.outboundBatchId && !r.outboundArrivalBatchId && !isFinal && remaining) status='stock';
    const name=safeName(r.name);
    const cf=parseCustomFields(r.customFields)||{}, sale=cf.__belloSale||{};
    const capturedCost=soldPurchaseCost(r.customFields);
    const wholesale=isWholesaleMarket(r.market);
    const wholesaleBasis=wholesale ? wholesaleAmounts(r.customFields) : null;
    const actualPack=['sold','closed'].includes(status) ? count(capturedCost?.soldQuantity)||count(wholesaleBasis?.soldQuantity)||count(meta?.salesQuantity)||count(sale.physicalQuantity) : null;
    const pack=actualPack||chairPack(r.name);
    const quantity=status==='stock' ? remaining*pack : status==='closed' && !actualPack && remaining ? remaining*pack : pack;
    const quantityBasis=actualPack?'販売数量記録':pack>1?'商品名の明示脚数':['stock','closed'].includes(status)&&remaining?'在庫数量':'1管理単位';
    const confirmedCategory=meta?.categoryState==='confirmed' ? metadata.categories.get(meta.categoryId) : null;
    const category=classify(confirmedCategory||'',titleBody(r.name))||null;
    if (category==='ラグ・カーペット') {omit(category);continue;}
    const registeredBrand=meta?.kindState==='confirmed' && metadata.kinds.get(meta.kindId)?.specification?.brand || cf.belloBrand || cf.brand || r.brand;
    const direct=typeof registeredBrand==='string' && clean(registeredBrand).length<=65 && !personMarker.test(registeredBrand) ? clean(registeredBrand) : null;
    const fromTitle = name!=='商品名非表示' && brandRules.find(b=>b.re.test(name))?.brand || null;
    const brand=direct||fromTitle||null;
    const brandBasis=direct?'登録値':fromTitle?'商品名のブランド辞書一致':'不明';
    const categoryBasis=confirmedCategory?'登録値':category && category!=='未分類'?'商品名から分類':'不明';
    let channel='unknown';
    if (status==='sold') {
      if (wholesale) channel='wholesale';
      else if (meta?.retail==='confirmed' || (meta?.retail!=='excluded' && retail.has(r.market))) channel='retail';
    }
    const settlementOnly=r.market==='トレファク業者間';
    const native=Boolean(count(sale.physicalQuantity));
    let purchaseCost=money(r.purchasePrice,native && status==='sold'?1:pack);
    let salePrice=status==='sold'?money(r.salePrice,quantity):null;
    if (wholesaleBasis && status==='sold') {
      purchaseCost=wholesaleUnit(r.purchasePrice,wholesaleBasis.costBasis,wholesaleBasis.soldQuantity,quantity);
      salePrice=wholesaleUnit(r.salePrice,wholesaleBasis.saleBasis,wholesaleBasis.soldQuantity,quantity);
    }
    if(capturedCost)purchaseCost=money(r.purchasePrice,quantity);
    if (status==='sold' && natural(meta?.saleCostTotal)!==null) purchaseCost=money(meta.saleCostTotal,quantity);
    const row={id:r.id, name, category, brand, purchaseDate, saleStartDate:saleStart,
      saleEndDate:['sold','closed'].includes(status)?saleDate:null,saleDate:['sold','closed'].includes(status)?saleDate:null,status,channel,exitType,
      saleEndMissing:isFinal && !date,conditionRating:typeof r.conditionRating==='string' && /^(?:(?:[1-5](?:\.0)?|[1-4]\.5)|[A-DＳS][+-]?)$/i.test(clean(r.conditionRating)) ? clean(r.conditionRating).toUpperCase() : null,
      purchaseCost,salePrice:status==='closed'?0:salePrice,currentPrice:status==='stock'?money(positive(r.plannedSalePrice),pack):null,
      initialPrice:null,fee:status==='sold'?money(r.saleCommission,quantity):null,shipping:money(r.sellerShippingCost,pack),
      maintenance:money(r.maintenanceCost??cf.maintenanceCost??cf.repairCost,pack),quantity};
    if(purchaseDateIssue)row.purchaseDateIssue=purchaseDateIssue;
    if(returned)row.returned=true;
    // An uncertain sales outcome does not erase a registered acquisition. Keep a
    // separate fact stream so pending or undated dispositions cannot understate purchases.
    if(!labels.includes('事務所備品')) {
      const purchaseReturned=typeof r.purchasePrice==='number'&&r.purchasePrice<0 ||
        labels.some(k=>typeof k==='string'&&/(?:仕入|購入).*返品|返品.*(?:仕入|購入)/.test(k));
      // A legacy split marker alone does not prove that the inherited price is
      // a physical-unit cost: title-only lots may still store their total price.
      const physicalBasis=count(capturedCost?.soldQuantity)||count(sale.physicalQuantity) || count(r.quantity)&&cf.__belloStockSplit?.sourceInventoryId;
      const purchaseQuantity=duplicateSplits.has(r.id)?null:['sold','closed'].includes(status)?quantity:
        physicalBasis?remaining||count(sale.physicalQuantity):remaining?remaining*pack:null;
      const purchaseUnitCost=duplicateSplits.has(r.id)?null:capturedCost?money(acquisitionUnitPrice(r)):status==='sold'?purchaseCost:wholesaleBasis?
        wholesaleUnit(r.purchasePrice,wholesaleBasis.costBasis,wholesaleBasis.soldQuantity,purchaseQuantity):physicalBasis?money(r.purchasePrice):purchaseCost;
      purchaseRecords.push({id:r.id,category,name,purchaseDate,purchaseDateIssue,purchaseCost:purchaseUnitCost,quantity:purchaseQuantity,purchaseReturned});
    }
    if(excludedSale) {omit(excludedSale);continue;}
    if (settlementOnly && status==='sold') row.settlementBasis='入金額・総額混在の可能性';
    if (quantityBasis!=='1管理単位') row.quantityBasis=quantityBasis;
    if (brand) row.brandBasis=brandBasis;
    records.push(row);tally(coverage.status,status);if(status==='sold')tally(coverage.channel,channel);
    tally(coverage.quantityBasis,quantityBasis);tally(coverage.categoryBasis,categoryBasis);tally(coverage.brandBasis,brandBasis);
  }
  records.sort((a,b)=>a.id.localeCompare(b.id));
  purchaseRecords.sort((a,b)=>a.id.localeCompare(b.id));
  coverage.retainedRows=records.length;
  for (const k of ['purchaseDate','saleStartDate','saleEndDate','saleDate','conditionRating','purchaseCost','salePrice','currentPrice','initialPrice','fee','shipping','maintenance','brand','category']) {
    const scope=records.filter(r=>['fee','saleDate','saleEndDate','salePrice'].includes(k)?r.status==='sold':k==='currentPrice'?r.status==='stock':r.status!=='unknown');
    coverage.fields[k]={known:scope.filter(r=>r[k]!==null&&r[k]!=='未分類').length,total:scope.length};
  }
  for (const [out,k] of [['purchaseRange','purchaseDate'],['saleRange','saleDate']]) {
    const values=records.map(r=>r[k]).filter(Boolean).sort();
    coverage[out]=values.length?[values[0],values.at(-1)]:[];
  }
  return {schemaVersion:1,extractedAt:source.extractedAt,asOf,records,purchaseHistory:analyzePurchases(purchaseRecords,asOf),coverage};
}

export function financialEvidence(rows, finance) {
  const evidence={values:{},notes:[],sources:[]};
  if (!finance) {
    evidence.notes.push('月次損益計算書を取り込んでいません。固定賃料・その他販管費・販売費用の補完条件を入力してください。');
    return evidence;
  }
  const {period,observedOn,expenses,rent,fees,shipping}=finance;
  if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(period) || !dateOnly(observedOn) || observedOn<=period+'-01') throw Error('PLの対象年月と取得日が不正です');
  if ([expenses,rent,fees,shipping].some(n=>!Number.isSafeInteger(n)||n<0)) throw Error('PLの科目金額が不正です');
  const other=expenses-rent-fees-shipping;
  if ([other,rent,fees,shipping].some(n=>!Number.isSafeInteger(n)||n<0)) throw Error('PLの費用内訳が一致しません');
  const retailRows=rows.filter(r=>r.status==='sold' && r.channel==='retail' && r.saleDate?.startsWith(period));
  const units=retailRows.reduce((n,r)=>n+r.quantity,0);
  const withFee=retailRows.filter(r=>r.fee!==null && r.salePrice>0 && r.fee<=r.salePrice);
  const denominator=withFee.reduce((n,r)=>n+r.salePrice*r.quantity,0);
  const numerator=withFee.reduce((n,r)=>n+r.fee*r.quantity,0);
  evidence.values={monthlyOtherSga:other,monthlyFixedRent:rent,maintenancePerUnit:0};
  if (denominator>0) evidence.values.retailFeeRate=numerator/denominator;
  if (units>0) evidence.values.retailShipping=shipping/units;
  evidence.period=period;
  evidence.observedOn=observedOn;
  evidence.sources.push('マネーフォワード クラウド会計 月次損益計算書（'+period+'月分、'+observedOn+'取得）');
  evidence.notes=[
    period+'の単月実績を固定費の月額としました。季節変動・その後の契約変更は含みません。',
    '月間その他販管費 '+other.toLocaleString('ja-JP')+'円 ＝ 販管費計 '+expenses.toLocaleString('ja-JP')+'円 − 地代家賃 '+rent.toLocaleString('ja-JP')+'円 − 販売手数料 '+fees.toLocaleString('ja-JP')+'円 − 荷造運賃 '+shipping.toLocaleString('ja-JP')+'円。借入元金を含まないPLを使用。',
    '固定賃料には全社の地代家賃を計上。倉庫と他拠点の内訳は未確認です。商品別配賦保管費は固定賃料に加算しません。',
    '商品別整備費の未入力分は追加支出0円の仮定です。人件費・外注工賃・修繕費等は月間その他販管費に残しています。',
    '取引単位の自社負担配送料は不明です。当月の荷造運賃を確認できた通常販売'+units+'点に配賦した補完値を使用。配送外注費のうち荷造運賃以外に計上された分はその他販管費に残します。',
    '通常販売の手数料補完率は対象月の手数料判明分'+withFee.length+'取引の手数料合計÷売価合計で推定。期間とチャネルのずれにより会計月の販売手数料総額とは一致しない場合があります。',
    '商品の金額とPLは各台帳の登録額です。商品別の税区分を確認できないため税抜・税込の統一換算を行っていません。'
  ];
  return evidence;
}


export function buildTurnoverDataset(source,brandRules,finance){
  const snapshot=normalize(source,brandRules);
  snapshot.settingsEvidence=financialEvidence(snapshot.records,finance);
  snapshot.sources=['BELLO在庫管理システムの在庫・販売記録、作業区分マスター、確定済みの分析補正情報（日本時間 '+snapshot.asOf+' 読み取り）',...snapshot.settingsEvidence.sources];
  snapshot.notes=[
    '販売済みは販売終了日・発送完了等の完了区分があり、0円以上の売価または価格未入力で通常販売先が確認できる記録。在庫は残数が正で販売終了日がなく、未入金・備品・廃棄・完了等の区分に該当しない記録。矛盾・欠損による状態不明は原票数に残します。',
    '仕入れ日は在庫台帳の取引年月日。未来日、成約後の仕入れ日、不正な日付は未確認としています。販売終了日を成約日として使用します。販売期間は登録された販売開始日→販売終了日だけで計算し、開始日欠損を仕入れ日から補完しません。仕入れ日→成約日・分析日は資金拘束と保管費に使います。',
    '販売済みの通常／業者間はモール名・業販先または確認済み区分から決定。「直接取引」のように個人・業者を特定できないものは販売先不明です。トレファク業者間には入金額登録と売上総額登録の混在があり得ます。',
    '在庫残数、明示的な販売脚数・セット数がある記録は一点換算。業者間は売上・原価ごとの単価／合計額の登録を優先。新システムの通常販売は仕入単価を継承し、旧取込の脚セットは原価総額・売価総額を明示脚数で按分します。脚数不明の成約は1管理単位。異種家具セットを個別配分していません。',
    'カテゴリーは登録値を優先し、未登録時は商品名の家具種別から推定。ブランドは登録値または商品名と自社ブランド辞書の一致。関連商品・検索用語を除いた商品名を使用します。',
    '現在価格は未販売品の登録予定販売価格。初回出品時の価格履歴を確認できないため、成約価格を当初価格に遡及していません。',
    '廃棄・無償提供は明示区分と登録販売終了日が両方ある記録だけを売上0円の競合終了として扱い、通常販売に数えません。終了日未確認の処分・備品・未入金は推定で補完しません。値下げ履歴も現在価格から遡及しません。',
    '仕入れ時配送費・購入者が別途支払った送料・売却時配送料金は自社負担配送費に合算しません。修繕費と配送料の登録がない商品は欠損のままです。',
    '月別仕入額は登録仕入単価×確認数量の集計です。入金待ち・成約状態不明・終了日未確認の処分も仕入記録には含め、未分類も集計します。削除・統合済み、事務所備品、ラグ・カーペット、明示的な仕入返品・負の仕入額は対象外です。分割後の残数と売却・分割分を同じ仕入月に集計し、同一分割処理の重複や数量不明は未算出に残します。税区分の統一や支払履歴との照合をしておらず、監査済みの現金支出額ではありません。'
  ];
  return snapshot;
}
