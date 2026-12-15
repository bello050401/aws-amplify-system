// Product economics use per-item yen; quantities are explicit multiplicities of a dated record.
export const CATEGORY_SPECS = [
  ['ダイニングチェア',1],['スツール',1],['ワゴン',1],['テーブル（分解保管）',1],
  ['デスク（分解保管）',1],['パーソナルチェア',2],['オットマン',1],['ベンチ',2],
  ['照明',2.5],['ミラー',2.5],['サイドテーブル',0.5],['ソファ',5],['収納家具',5],
  ['テレビボード',5],['サイドボード',5],['ベッド・マットレス',5],['小物',null,250]
].map(([name,space,monthlyOverride=null]) => ({name,space,monthlyOverride}));

export const BASE_CATEGORY_CONFIG = Object.fromEntries(CATEGORY_SPECS.map(({name,space,monthlyOverride}) =>
  [name,{space,monthlyOverride}]));
export const DEFAULT_SETTINGS = {
  targetMonthlySales:10000000, targetAnnualSales:100000000, normalCostRatio:0.35, targetTurnMonths:3,
  targetInventory:10500000, rentPerTsubo:5500, chairsPerTsubo:10, wholesaleCostRatio:1,
  months:12, minBandSamples:20, categories:BASE_CATEGORY_CONFIG
};
export const PRICE_BANDS = ['3万円未満','3万〜10万円未満','10万円以上'];

const categoryRules = [
  ['ラグ・カーペット',/ラグ(?:マット)?(?:$|[\s/・])|カーペット|絨毯|じゅうたん|キリム|\b(rug|carpet)s?\b/i],
  ['サイドテーブル',/サイドテーブル|ナイトテーブル|コーヒーサイド|side\s*table|ナイトスタンド/i],
  ['テレビボード',/テレビ(?:ボード|台|スタンド)|TV(?:ボード|台|スタンド)|メディア(?:ボード|コンソール)/i],
  ['サイドボード',/サイドボード|リビングボード|クレデンザ|sideboard/i],
  ['オットマン',/オットマン|フットスツール|足置き|フットレスト|ottoman/i],
  ['スツール',/スツール|丸椅子|stool/i],['ベンチ',/ベンチ|長椅子|bench/i],
  ['ソファ',/ソファ|ソフア|カウチ|ラブシート|sofa/i],
  ['パーソナルチェア',/パーソナル|ラウンジ|イージーチェア|リクライニング|ロッキング|安楽椅子|デスクチェア|オフィスチェア|ワークチェア/i],
  ['ダイニングチェア',/チェア|椅子|イス|いす|chair/i],
  ['ワゴン',/ワゴン|トロリー|キッチンカート|wagon/i],
  ['デスク（分解保管）',/デスク|学習机|書斎机|ワークデスク|desk/i],
  ['テーブル（分解保管）',/テーブル|座卓|卓袱台|ダイニング卓|ちゃぶ台|table/i],
  ['照明',/照明|シャンデリア|ペンダントライト|ランプ|フロアライト|ブラケットライト|ウォールライト|シーリングライト|lamp/i],
  ['ミラー',/ミラー|姿見|スタンド鏡|壁掛け鏡|^鏡$|mirror/i],
  ['ベッド・マットレス',/ベッド|ベット|マットレス|mattress/i],
  ['収納家具',/収納|キャビネット|シェルフ|本棚|飾り棚|食器棚|ラック|タンス|箪笥|チェスト|カップボード|書棚|ロッカー|ブックケース/i],
  ['小物',/小物|花瓶|フラワーベース|オブジェ|アート|インテリア雑貨|置物|傘立て/i]
];
export function classifyCategory(raw, name='') {
  const normalize = text => String(text ?? '').normalize('NFKC').trim();
  const cat = normalize(raw);
  if (categoryRules[0][1].test(cat)) return 'ラグ・カーペット';
  const title = normalize(name).split(/(?:検索(?:用|ワード|キーワード)?[：:]|関連(?:語|ワード)?[：:]|[#＃])/u)[0]
    .replace(/ハ[ー−]?マン[・\s]*ミラ[ー−]?|Herman\s*Miller|ルイス[・\s]*ポールセン|ブラック/gi,' ');
  const seat=/(?:チェア|椅子|イス|ベンチ|chairs?|benches?)\b/i.test(title) || /チェア|椅子|イス|ベンチ/.test(title);
  const tableTop=/テーブル|ダイニング卓|\btable\b/i.test(title);
  const mixed=seat && tableTop || /(?:ソファ|カウチ)/.test(title) && /オットマン|テーブル/.test(title) ||
    /(?:デスク|学習机)/.test(title) && /ワゴン|チェア|椅子/.test(title);
  const only=/(?:チェア|椅子|テーブル|ソファ|デスク)(?:のみ|単品)|(?:テーブル|椅子|チェア)(?:は)?別売/.test(title);
  if (!only && (/ダイニング\s*[2-9二三四五六七八九]\s*点\s*セット|ダイニングセット|dining\s+set\b/i.test(title) ||
      mixed && /セット|付属|付き|点組|\bset\b|[+&]/i.test(title))) return '未分類';
  if (/テーブル\s*(?:ランプ|ライト)|デスク\s*(?:ランプ|ライト)|(?:table|desk)\s*(?:lamp|light)/i.test(title)) return '照明';
  if (only) {
    if (/(?:テーブルのみ|テーブル単品|(?:椅子|チェア)(?:は)?別売)/.test(title)) return 'テーブル（分解保管）';
    if (/(?:椅子|チェア)(?:のみ|単品)|テーブル(?:は)?別売/.test(title)) {
      return /ラウンジ|パーソナル|イージーチェア/.test(title)?'パーソナルチェア':'ダイニングチェア';
    }
  }
  const exact = CATEGORY_SPECS.find(c => normalize(c.name) === cat);
  // Combined shop taxonomy labels (e.g. チェア/ベンチ/スツール) describe a menu, not the individual item.
  if (exact) return exact.name;
  const match = text => categoryRules.find(([,pattern])=>pattern.test(text))?.[0];
  const result = /[・/]/.test(cat) ? match(title) || match(cat) : match(cat) || match(title);
  return result || '未分類';
}

const number = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
const money = value => number(value) !== null && value >= 0 ? value : null;
const ratio = (n,d) => Number.isFinite(n) && d > 0 ? n/d : null;
const sum = (rows, value) => rows.reduce((acc,row) => acc + value(row),0);
const DAY = 86400000;
function day(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) return null;
  const iso=value.slice(0,10);
  const time=Date.parse(iso+'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(iso) ? time : null;
}
const iso = time => new Date(time).toISOString().slice(0,10);
function anniversary(time, n) {
  const a=new Date(time);
  const max=new Date(Date.UTC(a.getUTCFullYear(),a.getUTCMonth()+n+1,0)).getUTCDate();
  return Date.UTC(a.getUTCFullYear(),a.getUTCMonth()+n,Math.min(a.getUTCDate(),max));
}
export function monthsBetween(first, last) {
  const start=typeof first==='number'?first:day(first),end=typeof last==='number'?last:day(last);
  if (start===null || end===null || end<start) return null;
  const a=new Date(start),b=new Date(end);
  let n=(b.getUTCFullYear()-a.getUTCFullYear())*12+b.getUTCMonth()-a.getUTCMonth();
  if (anniversary(start,n)>end) n--;
  const at=anniversary(start,n);
  return n+(end-at)/(anniversary(start,n+1)-at);
}
export function categoryStorage(category, settings={}) {
  const cfg={...BASE_CATEGORY_CONFIG[category],...settings.categories?.[category]};
  const space=money(cfg.space);
  const override=money(cfg.monthlyOverride);
  const base=ratio(money(settings.rentPerTsubo??5500),money(settings.chairsPerTsubo??10));
  return {space,monthlyStorage:override ?? (space!==null && base!==null ? space*base : null)};
}

const bandName = p => p===null?null:PRICE_BANDS[p<30000?0:p<100000?1:2];
function observedRow(record, asOf, settings) {
  const category=classifyCategory(record.category,record.name);
  const start=day(record.purchaseDate),listing=day(record.saleStartDate),end=day(record.saleEndDate??record.saleDate),cost=money(record.purchaseCost);
  if (start!==null && start>asOf) return null;
  const invalidSale=end!==null && start!==null && end<start;
  const futureSale=['sold','closed'].includes(record.status) && end!==null && end>asOf;
  const status=futureSale?'stock':record.status;
  const channel=record.channel==='retail' || record.channel==='wholesale' ? record.channel : 'unknown';
  const durationEnd=status==='stock'?asOf:['sold','closed'].includes(status) && !invalidSale && end!==null && end<=asOf?end:null;
  const saleClockEnd=status==='stock'?asOf:['sold','closed'].includes(status) && end!==null && end<=asOf?end:null;
  const validSaleClock=listing!==null && saleClockEnd!==null && listing<=saleClockEnd;
  const quantity=Number.isSafeInteger(record.quantity) && record.quantity>0 ? record.quantity : null;
  const initial=money(record.initialPrice);
  const proxy=cost!==null && settings.normalCostRatio>0 ? cost/settings.normalCostRatio : null;
  const band=bandName(initial??proxy);
  return {...record,category,quantity,status,exitType:futureSale?null:record.exitType,channel:futureSale?'unknown':channel,
    saleStartDate:listing===null?null:iso(listing),saleEndDate:futureSale?null:record.saleEndDate??record.saleDate??null,
    saleDate:futureSale?null:record.saleEndDate??record.saleDate??null,purchaseCost:cost,salePrice:futureSale?null:money(record.salePrice),
    currentPrice:futureSale?null:money(record.currentPrice),fee:futureSale?null:money(record.fee),
    shipping:futureSale?null:money(record.shipping),maintenance:futureSale?null:money(record.maintenance),
    ageMonths:durationEnd!==null && start!==null?monthsBetween(start,durationEnd):null,
    saleAgeDays:validSaleClock?(saleClockEnd-listing)/DAY:null,
    saleAgeMonths:validSaleClock?monthsBetween(listing,saleClockEnd):null,
    preparationDays:start!==null && listing!==null && listing>=start && listing<=asOf?(listing-start)/DAY:null,
    invalidSaleDuration:listing!==null && saleClockEnd!==null && listing>saleClockEnd,
    band,bandBasis:initial!==null?'initialPrice':proxy!==null?'costProxy':'unknown',invalidSale,
    event:status==='stock'?'censored':status==='closed'?record.exitType:status==='sold'?channel:null,...categoryStorage(category,settings)};
}
const survivalAge = row => row.saleAgeMonths===undefined ? row.ageMonths : row.saleAgeMonths;
function groupIntervals(rows) {
  const intervals=new Map();
  for (const r of rows) {
    if (survivalAge(r)===null || !r.event) continue;
    const t=survivalAge(r),counts=intervals.get(t)||{censored:0,retail:0,wholesale:0,unknown:0,disposal:0,giveaway:0};
    counts[r.event]+=r.quantity;
    intervals.set(t,counts);
  }
  return [...intervals].sort((a,b)=>a[0]-b[0]);
}
export function estimateSurvival(rows) {
  const times=groupIntervals(rows);
  let atRisk=sum(rows,r=>survivalAge(r)!==null && r.event ? r.quantity : 0);
  let survival=1, median=null,rmst=0,previous=0, at=0;
  const months=[];
  for (let m=1;m<=12;m++) {
    const risk=atRisk, startSurvival=survival;
    let retail=0,wholesale=0,unknown=0,disposal=0,giveaway=0,censored=0,local=1,retailP=0,wholesaleP=0,unknownP=0,disposalP=0,giveawayP=0;
    while (at<times.length && times[at][0]<=m) {
      const [t,d]=times[at++];
      rmst+=survival*(t-previous); previous=t;
      const exits=d.retail+d.wholesale+d.unknown+(d.disposal||0)+(d.giveaway||0);
      retailP+=local*d.retail/atRisk; wholesaleP+=local*d.wholesale/atRisk; unknownP+=local*d.unknown/atRisk;
      disposalP+=local*(d.disposal||0)/atRisk;giveawayP+=local*(d.giveaway||0)/atRisk;
      disposal+=d.disposal||0;giveaway+=d.giveaway||0;retail+=d.retail; wholesale+=d.wholesale; unknown+=d.unknown; censored+=d.censored;
      local*=1-exits/atRisk; survival=startSurvival*local;
      if (median===null && survival<=0.5) median=t;
      atRisk-=exits+d.censored;
    }
    // Ending the last observation before a boundary does not establish a full month of exposure.
    const supported=risk>0 && (atRisk>0 || survival===0 || previous>=m);
    if (supported && previous<m) {rmst+=survival*(m-previous); previous=m;}
    months.push({month:m,atRisk:risk,retail,wholesale,unknown,disposal,giveaway,censored,
      disposalProbability:supported?disposalP:null,giveawayProbability:supported?giveawayP:null,
      retailProbability:supported?retailP:null,wholesaleProbability:supported?wholesaleP:null,
      unknownProbability:supported?unknownP:null,retainedProbability:supported?survival:(survival===0&&times.length?0:null),
      conditionalRetention:supported?local:null});
  }
  // Median can legitimately lie beyond the 12-month decision window.
  while (median===null && at<times.length) {
    const [time,d]=times[at++],exits=d.retail+d.wholesale+d.unknown+(d.disposal||0)+(d.giveaway||0);
    survival*=1-exits/atRisk; atRisk-=exits+d.censored;
    if (survival<=0.5) median=time;
  }
  const aged=rows.filter(r=>survivalAge(r)>12 && r.event);
  const exposure=sum(aged,r=>(survivalAge(r)-12)*r.quantity);
  const exits=sum(aged,r=>r.event==='censored'?0:r.quantity);
  const eventProbability=exposure>=1 ? 1-Math.exp(-exits/exposure) : null;
  const tailRisk=cause=>eventProbability===null ? null : exits ? eventProbability*sum(aged,r=>r.event===cause?r.quantity:0)/exits : 0;
  return {months,medianMonths:median,restrictedMeanMonths:(times.at(-1)?.[0]>=12 || months.at(-1)?.retainedProbability===0)?rmst:null,
    tail:{ageFrom:12,recordCount:aged.length,exposureUnitMonths:exposure,retailProbability:tailRisk('retail'),
      wholesaleProbability:tailRisk('wholesale'),unknownProbability:tailRisk('unknown'),
      disposalProbability:tailRisk('disposal'),giveawayProbability:tailRisk('giveaway'),
      conditionalRetention:eventProbability===null?null:1-eventProbability}};
}
const trackedFields=['saleStartDate','purchaseDate','purchaseCost','saleDate','salePrice','fee','shipping','maintenance',
  'currentPrice','quantity','brand','channel'];
export function itemEconomics(row) {
  const age=money(row.ageMonths), unitStorage=money(row.monthlyStorage), cost=money(row.purchaseCost);
  const storage=age!==null && unitStorage!==null ? age*unitStorage : null;
  const sale=money(row.salePrice),fee=money(row.fee),ship=money(row.shipping),maint=money(row.maintenance);
  let net=null;
  if (storage!==null && maint!==null) {
    if (row.status==='stock') net=-maint-storage;
    if (row.status==='sold' && [sale,cost,fee,ship].every(v=>v!==null)) net=sale-cost-fee-ship-maint-storage;
  }
  return {cumulativeStorage:storage,unitNetProfit:net,spaceMonthlyReturn:ratio(net,
    money(row.space)!==null && age!==null?row.space*age:0),
    capitalAnnualReturn:net===null?null:ratio(net*12,cost!==null && age!==null?cost*age:0)};
}

function missingFields(rows) {
  const result=Object.fromEntries(trackedFields.map(k=>[k,0]));
  for (const r of rows) for (const k of trackedFields) {
    if (['salePrice','saleDate','channel','fee','shipping'].includes(k) && r.status!=='sold') continue;
    if (k==='currentPrice' && r.status!=='stock') continue;
    const value=r[k];
    if (value===null || value===undefined || value==='' || value==='unknown' ||
        (k==='purchaseDate'||k==='saleDate'||k==='saleStartDate') && day(value)===null) result[k]+=r.quantity??1;
  }
  return result;
}
function mean(rows, fn) {
  let total=0,units=0;
  for (const row of rows) {
    const v=fn(row); if (!Number.isFinite(v)) continue;
    total+=v*row.quantity; units+=row.quantity;
  }
  return {value:ratio(total,units),units};
}
// Quantity-weighted quantiles avoid expanding bulk lots into synthetic records.
function weightedMedian(rows, value) {
  const valid=rows.map(r=>({value:value(r),quantity:r.quantity})).filter(r=>Number.isFinite(r.value) && r.quantity>0).sort((a,b)=>a.value-b.value);
  const units=sum(valid,r=>r.quantity); if (!units) return null;
  const ranks=[Math.floor((units-1)/2),Math.floor(units/2)]; let cumulative=0, result=0,index=0;
  for (const r of valid) {cumulative+=r.quantity;while(index<2 && ranks[index]<cumulative){result+=r.value;index++;}}
  return result/2;
}
function durationSummary(rows) {
  const known=rows.filter(r=>Number.isFinite(r.saleAgeDays));
  return {units:sum(rows,r=>r.quantity),datedUnits:sum(known,r=>r.quantity),recordCount:rows.length,datedRecordCount:known.length,
    missingQuantityRecords:rows.filter(r=>r.quantity===null).length,
    missingStartUnits:sum(rows.filter(r=>day(r.saleStartDate)===null),r=>r.quantity),
    invalidDateUnits:sum(rows.filter(r=>r.invalidSaleDuration),r=>r.quantity),
    meanDays:mean(known,r=>r.saleAgeDays).value,medianDays:weightedMedian(known,r=>r.saleAgeDays)};
}
function channelDurations(rows) {
  return Object.fromEntries(['retail','wholesale','unknown'].map(c=>[c,durationSummary(rows.filter(r=>r.channel===c))]));
}
function monthlyDurations(rows) {
  const buckets=new Map();
  for (const r of rows) {
    if(r.status!=='sold' || day(r.saleEndDate)===null) continue;
    const month=r.saleEndDate.slice(0,7);if(!buckets.has(month))buckets.set(month,[]);buckets.get(month).push(r);
  }
  return [...buckets].sort(([a],[b])=>a.localeCompare(b)).map(([month,members])=>({month,...durationSummary(members),
    channels:channelDurations(members),categories:Object.fromEntries([...new Set(members.map(r=>r.category))].map(category=>{
      const selected=members.filter(r=>r.category===category);return [category,{...durationSummary(selected),channels:channelDurations(selected)}];
    }))}));
}
// Purchase totals use the acquisition clock and registered unit costs. Sales channels do not
// partition purchases: unsold inventory has no eventual sales channel to attribute.
function purchaseSummary(rows) {
  const validQuantity=r=>Number.isSafeInteger(r.quantity)&&r.quantity>0;
  const known=rows.filter(r=>validQuantity(r)&&money(r.purchaseCost)!==null);
  const missingQuantityRecords=rows.filter(r=>!validQuantity(r)).length;
  const missingCostUnits=sum(rows.filter(r=>validQuantity(r)&&money(r.purchaseCost)===null),r=>r.quantity);
  const knownCost=known.length?sum(known,r=>r.purchaseCost*r.quantity):null;
  return {recordCount:rows.length,units:sum(rows.filter(validQuantity),r=>r.quantity),
    costKnownUnits:sum(known,r=>r.quantity),missingCostUnits,missingQuantityRecords,
    knownCost,totalCost:missingCostUnits||missingQuantityRecords?null:knownCost};
}
export function analyzePurchases(records,asOf) {
  asOf=typeof asOf==='number'?asOf:day(asOf);
  if(asOf===null)throw Error('分析日を確認してください。');
  const buckets=new Map(),exclusions=Object.fromEntries(
    ['missingDate','invalidDate','futureDate','returned','unknownStatus','unclassified','rugs'].map(key=>[key,{recordCount:0,units:0}]));
  for(const record of records) {
    const category=classifyCategory(record.category,record.name),date=day(record.purchaseDate);
    const reason=record.purchaseReturned===true||record.status==='purchase-returned'?'returned':
      category==='ラグ・カーペット'?'rugs':
      record.purchaseDateIssue==='future'||date!==null&&date>asOf?'futureDate':
      record.purchaseDateIssue&&record.purchaseDateIssue!=='missing'||date===null&&record.purchaseDate?'invalidDate':
      date===null?'missingDate':null;
    if(reason) {
      const excluded=exclusions[reason];excluded.recordCount++;
      if(Number.isSafeInteger(record.quantity)&&record.quantity>0 && excluded.units!==null)excluded.units+=record.quantity;
      else excluded.units=null;
      continue;
    }
    const month=iso(date).slice(0,7);if(!buckets.has(month))buckets.set(month,[]);
    buckets.get(month).push({...record,category});
  }
  return {monthlyPurchases:[...buckets].sort(([a],[b])=>a.localeCompare(b)).map(([month,rows])=>({month,...purchaseSummary(rows),
    categories:Object.fromEntries([...new Set(rows.map(r=>r.category))].map(category=>[category,purchaseSummary(rows.filter(r=>r.category===category))]))})),
    monthlyPurchaseExclusions:exclusions};
}
function preparationSummary(rows) {
  const valid=rows.filter(r=>Number.isFinite(r.preparationDays));
  const units=sum(valid,r=>r.quantity),counts=new Map();
  for(const r of valid) counts.set(r.preparationDays,(counts.get(r.preparationDays)||0)+r.quantity);
  return {meanDays:mean(valid,r=>r.preparationDays).value,medianDays:weightedMedian(valid,r=>r.preparationDays),
    units,recordCount:valid.length,leadTimeDistribution:[...counts].sort((a,b)=>a[0]-b[0]).map(([days,n])=>({days,weight:n/units}))};
}
function portfolioSummary(rows) {
  const cost=rows.filter(r=>Number.isFinite(r.purchaseCost)),space=rows.filter(r=>Number.isFinite(r.space)),listed=rows.filter(r=>Number.isFinite(r.saleAgeMonths));
  return {stockUnits:sum(rows,r=>r.quantity),costKnownUnits:sum(cost,r=>r.quantity),capital:cost.length?sum(cost,r=>r.purchaseCost*r.quantity):null,
    spaceKnownUnits:sum(space,r=>r.quantity),space:space.length?sum(space,r=>r.space*r.quantity):null,
    listedUnits:sum(listed,r=>r.quantity),unlistedUnits:sum(rows.filter(r=>!Number.isFinite(r.saleAgeMonths)),r=>r.quantity),
    purchaseDatedUnits:sum(rows.filter(r=>Number.isFinite(r.ageMonths)),r=>r.quantity)};
}
function channelFinancials(soldRows) {
  const result={};
  for (const channel of ['retail','wholesale','unknown']) {
    const members=soldRows.filter(r=>r.channel===channel);
    const priced=members.filter(r=>r.salePrice!==null);
    const paired=priced.filter(r=>r.purchaseCost!==null);
    const net=mean(members,r=>itemEconomics(r).unitNetProfit);
    const grossRecovery=paired.filter(r=>r.purchaseCost>0 && !r.settlementBasis);
    const recovered=grossRecovery.filter(r=>r.fee!==null && r.shipping!==null);
    const recoveryCost=sum(recovered,r=>r.purchaseCost*r.quantity),recoveryProceeds=sum(recovered,r=>(r.salePrice-r.fee-r.shipping)*r.quantity);
    result[channel]={units:sum(members,r=>r.quantity),priceKnownUnits:sum(priced,r=>r.quantity),pairedUnits:sum(paired,r=>r.quantity),
      revenue:priced.length?sum(priced,r=>r.salePrice*r.quantity):null,
      matchedRevenue:paired.length?sum(paired,r=>r.salePrice*r.quantity):null,
      grossProfit:paired.length?sum(paired,r=>(r.salePrice-r.purchaseCost)*r.quantity):null,
      cost:paired.length?sum(paired,r=>r.purchaseCost*r.quantity):null,netProfit:net.units?net.value*net.units:null,
      netKnownUnits:net.units,feeKnownUnits:sum(members.filter(r=>r.fee!==null),r=>r.quantity),
      shippingKnownUnits:sum(members.filter(r=>r.shipping!==null),r=>r.quantity),
      grossRecoveryCostRatio:ratio(sum(grossRecovery,r=>r.salePrice*r.quantity),sum(grossRecovery,r=>r.purchaseCost*r.quantity)),
      recoveryGrossRecordCount:grossRecovery.length,recoveryGrossUnits:sum(grossRecovery,r=>r.quantity),
      recoveryNetRecordCount:recovered.length,netSampleGrossCostRatio:ratio(sum(recovered,r=>r.salePrice*r.quantity),recoveryCost),
      netRecoveryUnits:sum(recovered,r=>r.quantity),netRecoveryRecordCount:recovered.length,
      netRecoveryCost:recovered.length?recoveryCost:null,netRecoveryProceeds:recovered.length?recoveryProceeds:null,
      netRecoveryCostRatio:ratio(recoveryProceeds,recoveryCost)};
    if (!members.length) Object.assign(result[channel],{revenue:0,matchedRevenue:0,cost:0,grossProfit:0,netProfit:0});
  }
  return result;
}
function wholesaleAges(rows) {
  return [[0,1],[1,2],[2,3],[3,4],[4,6],[6,12],[12,null]].map(([fromMonths,toMonths])=>({fromMonths,toMonths,
    ...channelFinancials(rows.filter(r=>r.saleAgeMonths!==null && r.saleAgeMonths>=fromMonths && (toMonths===null || r.saleAgeMonths<toMonths))).wholesale}));
}
function groupStats(category, band, rows, settings) {
  const sold=rows.filter(r=>r.status==='sold'), stock=rows.filter(r=>r.status==='stock');
  const retail=sold.filter(r=>r.channel==='retail'), wholesale=sold.filter(r=>r.channel==='wholesale');
  const q=r=>r.quantity;
  const purchase=mean(rows,r=>r.purchaseCost),sale=mean(sold,r=>r.salePrice);
  const grossRows=sold.filter(r=>r.salePrice!==null && r.purchaseCost!==null);
  const gross=mean(grossRows,r=>r.salePrice-r.purchaseCost);
  const ratioRows=grossRows.filter(r=>r.salePrice>0);
  const soldAge=mean(sold,r=>r.saleAgeMonths), soldDays=durationSummary(sold);
  const retailPrice=mean(retail,r=>r.salePrice),wholesalePrice=mean(wholesale,r=>r.salePrice);
  const fee=mean(retail,r=>r.fee),ship=mean(retail,r=>r.shipping),maint=mean(rows,r=>r.maintenance);
  const survival=estimateSurvival(rows);
  // A physical lot can be split across many inventory IDs. Without a reliable
  // lot ID, use a conservative purchase-date + title grouping for support only.
  // Unit-weighted competing risks above remain unchanged. Unknown purchase
  // date/title cannot establish an independent purchasing opportunity.
  const supportLotKey=r=>{
    const title=String(r.name??'').normalize('NFKC').trim()
      .replace(/^(?:(?:[\s☆※]*【[^】]*】|[\s☆※]*《[^》]*》|\s*\[[^\]]*\])\s*)+/u,'').trim();
    return day(r.purchaseDate)!==null && title && title!=='商品名非表示'?
      JSON.stringify([r.category,r.brand??null,r.purchaseDate,title]):null;
  };
  for (const month of survival.months) {
    month.atRiskRecords=new Set(rows.filter(r=>survivalAge(r)!==null && r.event &&
      (month.month===1?survivalAge(r)>=0:survivalAge(r)>month.month-1)).map(supportLotKey).filter(Boolean)).size;
    month.retailRecords=rows.filter(r=>r.event==='retail' && survivalAge(r)>month.month-1 && survivalAge(r)<=month.month).length;
  }
  const {space,monthlyStorage}=categoryStorage(category,settings);
  const storageRows=rows.filter(r=>r.ageMonths!==null && r.monthlyStorage!==null);
  const cumulativeStorage=storageRows.length?sum(storageRows,r=>r.ageMonths*r.monthlyStorage*r.quantity):null;
  // A known gross-return measure remains informative when item-level expenses are absent.
  // It is distinctly labelled and never substituted for profit after all expenses.
  const grossExposure=storageRows.filter(r=>r.space>0 && r.ageMonths>0 &&
    (r.status==='stock' || r.purchaseCost!==null && r.salePrice!==null));
  const beforeExpenses=sum(grossExposure,r=>((r.status==='stock'?0:r.salePrice-r.purchaseCost)-r.monthlyStorage*r.ageMonths)*r.quantity);
  const beforeAreaMonths=sum(grossExposure,r=>r.space*r.ageMonths*r.quantity);
  let net=0,areaMonths=0,capitalMonths=0,netUnits=0,areaProfit=0,capitalProfit=0,personalReturn=0,returnUnits=0;
  for (const r of storageRows) {
    // Unsold inventory contributes elapsed storage/maintenance and occupied resources.
    // Its purchase cost stays on the balance sheet until sold.
    const netUnit=itemEconomics(r).unitNetProfit;
    if (netUnit===null) continue;
    net+=netUnit*r.quantity; netUnits+=r.quantity;
    if (r.space>0 && r.ageMonths>0) {areaMonths+=r.space*r.ageMonths*r.quantity;areaProfit+=netUnit*r.quantity;}
    if (r.purchaseCost>0 && r.ageMonths>0) {
      capitalMonths+=r.purchaseCost*r.ageMonths*r.quantity; capitalProfit+=netUnit*r.quantity;
      if (r.status==='sold') {personalReturn+=netUnit/r.purchaseCost*12/r.ageMonths*r.quantity;returnUnits+=r.quantity;}
    }
  }
  return {key:band===null?category:category+'|'+band,category,band,recordCount:rows.length,
    purchasedUnits:sum(rows,q),closedUnits:sum(rows.filter(r=>r.status==='closed'),q),
    disposalUnits:sum(rows.filter(r=>r.exitType==='disposal'),q),giveawayUnits:sum(rows.filter(r=>r.exitType==='giveaway'),q),stockUnits:sum(stock,q),soldUnits:sum(sold,q),retailSoldUnits:sum(retail,q),
    wholesaleSoldUnits:sum(wholesale,q),unknownSoldUnits:sum(sold.filter(r=>r.channel==='unknown'),q),
    meanCost:purchase.value,meanSalePrice:sale.value,meanRetailPrice:retailPrice.value,meanWholesalePrice:wholesalePrice.value,
    meanGrossProfit:gross.value,costRatio:ratio(sum(grossRows,r=>r.purchaseCost*r.quantity),sum(grossRows,r=>r.salePrice*r.quantity)),
    meanItemCostRatio:mean(ratioRows,r=>r.purchaseCost/r.salePrice).value,
    meanSoldMonths:soldAge.value,meanSoldDays:soldDays.meanDays,medianSoldDays:soldDays.medianDays,
    saleDuration:soldDays,prepDelay:preparationSummary(rows),...survival,space,monthlyStorage,cumulativeStorage,totalNetProfit:netUnits?net:null,
    spaceMonthlyReturn:ratio(areaProfit,areaMonths),spaceAnnualReturn:ratio(areaProfit*12,areaMonths),
    spaceAnnualBeforeSellingCosts:ratio(beforeExpenses*12,beforeAreaMonths),
    capitalAnnualReturn:ratio(capitalProfit*12,capitalMonths),meanSoldAnnualReturn:ratio(personalReturn,returnUnits),
    meanRetailFee:fee.value,meanRetailShipping:ship.value,meanMaintenance:maint.value,
    channels:channelFinancials(sold),wholesaleBySaleAge:wholesaleAges(sold),
    coverage:{purchaseCost:purchase.units,salePrice:sale.units,grossProfit:gross.units,holdingMonths:mean(sold,r=>r.ageMonths).units,saleDuration:soldDays.datedUnits,
      retailPrice:retailPrice.units,wholesalePrice:wholesalePrice.units,retailFee:fee.units,retailShipping:ship.units,
      maintenance:maint.units,netProfit:netUnits,storageUnits:sum(storageRows,q),beforeExpenseSpaceUnits:sum(grossExposure,q),
      survivalUnits:sum(rows.filter(r=>r.saleAgeMonths!==null),q)},missing:missingFields(rows)};
}

export function analyzeHistory(records,settings={},options={}) {
  settings={...DEFAULT_SETTINGS,...settings};
  const asOf=day(options.asOf??new Date().toISOString().slice(0,10));
  if (asOf===null) throw Error('分析日を確認してください。');
  const excluded={rugs:0,unclassified:0,unknownStatus:0,missingQuantity:0,futurePurchase:0,invalidDates:0};
  const rows=[],unresolvedStock=[];
  for (const record of records) {
    if(record.returned===true||record.status==='returned')continue;
    const row=observedRow(record,asOf,settings);
    if (!row) {excluded.futurePurchase++;continue;}
    if (row.category==='ラグ・カーペット') {excluded.rugs++;continue;}
    if (row.category==='未分類') {
      excluded.unclassified++;
      if (row.status==='stock') unresolvedStock.push({...row,space:null,reason:'カテゴリー未分類'});
      continue;
    }
    if (!['sold','stock','closed'].includes(row.status)) {excluded.unknownStatus++;continue;}
    if (row.quantity===null) {excluded.missingQuantity++;continue;}
    if (row.invalidSale) excluded.invalidDates++;
    rows.push(row);
  }
  const categories=new Map();
  for (const r of rows) {
    if (!categories.has(r.category)) categories.set(r.category,[]);
    categories.get(r.category).push(r);
  }
  const groups=[],bands=[],salePriceBands=[],stock=[],productProfiles=[],bandBasis={initialPrice:0,costProxy:0,unknown:0};
  const minBand=Math.max(2,Math.floor(settings.minBandSamples||DEFAULT_SETTINGS.minBandSamples));
  for (const {name} of CATEGORY_SPECS) {
    const members=categories.get(name);
    if (!members) continue;
    const group=groupStats(name,null,members,settings);
    groups.push(group);
    const eligibleBands=new Set();
    for (const band of PRICE_BANDS) {
      const forecastMembers=members.filter(r=>r.band===band);
      const dated=forecastMembers.filter(r=>r.saleAgeMonths!==null);
      // Distinct records, not the quantity of one set, govern the evidence threshold.
      if (dated.length>=minBand && dated.some(r=>r.event==='retail') && dated.some(r=>r.saleAgeMonths>0)) {
        bands.push(groupStats(name,band,forecastMembers,settings));
        eligibleBands.add(band);
      }
      const realized=members.filter(r=>r.status==='sold' && bandName(r.salePrice)===band);
      if (realized.length>=minBand) salePriceBands.push(groupStats(name,band,realized,settings));
    }
    const definitions=new Map();
    for (const row of members) {
      const brand=row.brand,condition=typeof row.conditionRating==='string' && row.conditionRating?row.conditionRating:null;
      const candidates=[brand?{brand}:null,condition?{conditionRating:condition}:null,
        brand&&row.band?{brand,band:row.band}:null,brand&&condition?{brand,conditionRating:condition}:null,
        row.band&&condition?{band:row.band,conditionRating:condition}:null,
        brand&&row.band&&condition?{brand,band:row.band,conditionRating:condition}:null].filter(Boolean);
      for (const match of candidates) definitions.set(JSON.stringify(match),match);
    }
    for (const [id,match] of definitions) {
      const selected=members.filter(r=>Object.entries(match).every(([key,value])=>r[key]===value));
      const dated=selected.filter(r=>r.saleAgeMonths!==null);
      if (dated.length<minBand || !dated.some(r=>r.event==='retail') || !dated.some(r=>r.saleAgeMonths>0)) continue;
      const profile=groupStats(name,match.band??null,selected,settings);
      productProfiles.push({...profile,key:name+'|profile|'+id,match:{category:name,...match},specificity:Object.keys(match).length});
    }
    for (const row of members) {
      bandBasis[row.bandBasis]+=row.quantity;
      if (row.status==='stock') stock.push({...row,...itemEconomics(row),groupKey:eligibleBands.has(row.band)?name+'|'+row.band:name});
    }
  }
  const dated=rows.filter(r=>day(r.purchaseDate)!==null),first=dated.reduce((m,r)=>Math.min(m,day(r.purchaseDate)),Infinity);
  const monthsObserved=Number.isFinite(first)?monthsBetween(first,asOf+DAY):null;
  const purchased=dated.reduce((n,r)=>n+r.quantity,0);
  const sold=rows.filter(r=>r.status==='sold' && day(r.saleDate)!==null && day(r.saleDate)>=first && day(r.saleDate)<=asOf && !r.invalidSale);
  const throughput={firstDate:Number.isFinite(first)?iso(first):null,monthsObserved,
    purchaseUnitsPerMonth:ratio(purchased,monthsObserved),soldUnitsPerMonth:ratio(sum(sold,r=>r.quantity),monthsObserved)};
  const currentStock=records.filter(r=>!r.returned&&r.purchaseDateIssue!=='future').map(r=>observedRow(r,asOf,settings))
    .filter(r=>r&&r.status==='stock'&&r.category!=='ラグ・カーペット').map(r=>({...r,...itemEconomics(r)}));
  const periodRows=records.filter(r=>!r.returned).map(r=>observedRow({...r,purchaseDate:null},asOf,settings))
    .filter(r=>r&&r.category!=='ラグ・カーペット');
  const actualSold=periodRows.filter(r=>r.status==='sold');
  return {asOf:iso(asOf),groups,bands,salePriceBands,productProfiles,stock,currentStock,
    ...(options.purchaseHistory??analyzePurchases(records,asOf)),monthlySaleDurations:monthlyDurations(periodRows),
    categorySaleDurations:Object.fromEntries([...new Set(actualSold.map(r=>r.category))].map(category=>{
      const members=actualSold.filter(r=>r.category===category);return [category,{...durationSummary(members),channels:channelDurations(members)}];
    })),
    monthlySaleDurationExclusions:{
      missingEndUnits:sum(records.filter(r=>r.saleEndMissing || r.status==='sold' && day(r.saleEndDate??r.saleDate)===null),r=>Number.isSafeInteger(r.quantity)&&r.quantity>0?r.quantity:0),
      missingEndRecords:records.filter(r=>r.saleEndMissing || r.status==='sold' && day(r.saleEndDate??r.saleDate)===null).length},prepDelay:preparationSummary(rows),portfolio:{...portfolioSummary([...stock,...unresolvedStock.filter(r=>Number.isSafeInteger(r.quantity)&&r.quantity>0)]),unclassifiedUnits:sum(unresolvedStock,r=>r.quantity||0)},unresolvedStock,throughput,bandBasis,excluded,missing:missingFields(rows),
    channels:channelFinancials(rows.filter(r=>r.status==='sold')),wholesaleBySaleAge:wholesaleAges(rows.filter(r=>r.status==='sold')),
    coverage:{inputRows:records.length,analyzedRows:rows.length,analyzedUnits:sum(rows,r=>r.quantity),
      closedUnits:sum(rows.filter(r=>r.status==='closed'),r=>r.quantity),purchasedDatedUnits:purchased,stockUnits:sum(stock,r=>r.quantity),soldUnits:sum(rows.filter(r=>r.status==='sold'),r=>r.quantity),
      survivalUnits:sum(rows.filter(r=>r.saleAgeMonths!==null),r=>r.quantity)}};
}

// Integrate a grouped competing-risk curve over a fractional month interval.
// Constant total event intensity within each month is an explicit interpolation assumption.
function retailRiskBetween(group, start, end) {
  if (!Number.isFinite(start) || end <= start) return null;
  let retained=1, p=0;
  let t=start;
  while (t<end-1e-8 && retained>0) {
    const i=Math.floor(t+1e-8), until=Math.min(end,i+1), fraction=until-t;
    const bucket=group.months[i] || group.tail;
    if (!bucket || bucket.retailProbability===null || bucket.conditionalRetention===null) return null;
    const exits=1-bucket.conditionalRetention;
    if (exits>0) {
      const fractionalExits=1-Math.pow(bucket.conditionalRetention,fraction);
      p+=retained*fractionalExits*bucket.retailProbability/exits;
      retained*=1-fractionalExits;
    }
    t=until;
  }
  return Math.max(0,Math.min(1,p));
}

export function matchingProductProfiles(profiles,row) {
  return (profiles||[]).filter(p=>p.match&&Object.entries(p.match).every(([field,wanted])=>row[field]===wanted))
    .sort((a,b)=>b.specificity-a.specificity||b.recordCount-a.recordCount);
}
export function validateHistory(records,settings={},options={}) {
  const end=day(options.asOf??new Date().toISOString().slice(0,10));
  if (end===null) throw Error('検証日を確認してください。');
  const holdoutMonths=Math.min(12,Math.max(1,Math.floor(options.holdoutMonths??3)));
  const cutoff=anniversary(end,-holdoutMonths);
  const training=records.filter(r=>{
    const acquired=day(r.purchaseDate),started=day(r.saleStartDate),ended=day(r.saleEndDate??r.saleDate);
    return (acquired!==null?acquired<=cutoff:started!==null && started<=cutoff) && (!['sold','closed'].includes(r.status) || ended!==null);
  }).map(r=>{
    const sold=day(r.saleEndDate??r.saleDate);
    // No sale, cost, price, channel or status observed after the cutoff is used as a predictor.
    if (['sold','closed'].includes(r.status) && sold>cutoff) return {...r,status:'stock',exitType:null,saleDate:null,saleEndDate:null,salePrice:null,
      saleStartDate:day(r.saleStartDate)!==null && day(r.saleStartDate)<=cutoff?r.saleStartDate:null,
      fee:null,shipping:null,maintenance:null,currentPrice:null,conditionRating:null,channel:'unknown'};
    // Undated maintenance on inventory still open today may have happened during the holdout.
    return {...r,currentPrice:null,conditionRating:null,saleStartDate:day(r.saleStartDate)!==null && day(r.saleStartDate)<=cutoff?r.saleStartDate:null,
      maintenance:r.status==='sold'?r.maintenance:null};
  });
  const model=analyzeHistory(training,settings,{asOf:iso(cutoff)});
  const models=new Map([...model.groups,...model.bands].map(g=>[g.key,g]));
  const result={cutoff:iso(cutoff),end:iso(end),holdoutMonths,trainingUnits:model.coverage.analyzedUnits,
    testUnits:0,eligibleUnits:0,skippedUnits:0,unknownOutcomeUnits:0,predictedRetailUnits:null,actualRetailUnits:null,
    meanPredictedProbability:null,actualRate:null,brierScore:null,reason:null};
  const monetary={};
  for (const measure of ['retailRevenue','grossProfit','contribution']) {
    monetary[measure]={units:0,predicted:null,actual:null,error:null};
  }
  const addMoney=(key,units,predicted,actual)=>{
    if (!Number.isFinite(predicted) || !Number.isFinite(actual)) return;
    const m=monetary[key];
    m.units+=units;m.predicted=(m.predicted??0)+units*predicted;m.actual=(m.actual??0)+units*actual;
  };
  let expected=0,actual=0,loss=0;
  for (const r of records) {
    const start=day(r.saleStartDate), sold=day(r.saleEndDate??r.saleDate);
    if (start===null || start>cutoff || !Number.isSafeInteger(r.quantity) || r.quantity<1 ||
        !['stock','sold','closed'].includes(r.status) || ['sold','closed'].includes(r.status) && (sold===null || sold<=cutoff)) continue;
    const category=classifyCategory(r.category,r.name);
    if (!BASE_CATEGORY_CONFIG[category]) continue;
    result.eligibleUnits+=r.quantity;
    if (r.status==='sold' && sold<=end && !['wholesale','retail'].includes(r.channel)) {
      result.unknownOutcomeUnits+=r.quantity;result.skippedUnits+=r.quantity;continue;
    }
    const known=observedRow({...r,status:'stock',saleDate:null,saleEndDate:null,conditionRating:null,currentPrice:null},cutoff,{...DEFAULT_SETTINGS,...settings});
    const startAge=monthsBetween(start,cutoff), endAge=monthsBetween(start,end);
    if (!known) {result.skippedUnits+=r.quantity;continue;}
    const band=models.get(category+'|'+known.band), group=models.get(category);
    let profile=null,probability=null;
    for(const segment of [...matchingProductProfiles(model.productProfiles,known),band,group]){
      if(!segment)continue;
      probability=retailRiskBetween(segment,startAge,endAge);
      if(probability!==null){profile=segment;break;}
    }
    if (probability===null) {result.skippedUnits+=r.quantity;continue;}
    const truth=r.status==='sold' && sold<=end && r.channel==='retail' ? 1 : 0;
    result.testUnits+=r.quantity; expected+=probability*r.quantity; actual+=truth*r.quantity;
    loss+=(probability-truth)**2*r.quantity;
    const unitPrice=profile?.meanRetailPrice??group?.meanRetailPrice;
    const actualPrice=truth?money(r.salePrice):0,cost=money(r.purchaseCost);
    if (Number.isFinite(unitPrice) && actualPrice!==null) {
      addMoney('retailRevenue',r.quantity,probability*unitPrice,actualPrice);
      if (cost!==null) {
        addMoney('grossProfit',r.quantity,probability*(unitPrice-cost),actualPrice-truth*cost);
        const fees=[profile.meanRetailFee??group?.meanRetailFee,profile.meanRetailShipping??group?.meanRetailShipping,
          profile.meanMaintenance??group?.meanMaintenance];
        const realized=[money(r.fee),money(r.shipping),money(r.maintenance)];
        if (fees.every(Number.isFinite) && (!truth || realized.every(Number.isFinite))) {
          addMoney('contribution',r.quantity,probability*(unitPrice-cost-fees.reduce((x,y)=>x+y,0)),
            truth?actualPrice-cost-realized.reduce((x,y)=>x+y,0):0);
        }
      }
    }
  }
  if (result.testUnits) {
    result.predictedRetailUnits=expected;result.actualRetailUnits=actual;
    result.meanPredictedProbability=expected/result.testUnits;result.actualRate=actual/result.testUnits;
    result.brierScore=loss/result.testUnits;
  } else result.reason='検証開始時点の在庫と、評価できる期間の販売実績が不足しています。';
  for (const m of Object.values(monetary)) if (m.units>0) m.error=m.predicted-m.actual;
  result.monetary=monetary;
  return result;
}
