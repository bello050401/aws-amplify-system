// All prices are per unit (JPY), rates are fractions, space is in dining-chair equivalents.
// Fractional quantities are expectations across the portfolio, not orders to execute.
export const SIMULATION_DEFAULTS = {
  initialCash:null, warehouseSpaces:null, monthlyPurchaseLimit:null, monthlyMaintenanceLimit:null,
  monthlySalesLimit:null, monthlyOtherSga:null, monthlyFixedRent:null, storageMode:'fixed',
  retailFeeRate:null, retailShipping:null, maintenancePerUnit:null, wholesaleFeeRate:0,
  wholesaleTransport:0, newSaleMultiplier:1, purchaseLimitMultiplier:1
};
const valid = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const value = (n, fallback=0) => valid(n) ? n : fallback;
const clamp = n => Math.max(0,Math.min(1,n));
const sum = (rows,fn) => rows.reduce((total,row)=>total+fn(row),0);
const eps = 1e-8;
const sourceNote = '予測数量は期待値。期首にすでに期限を過ぎた在庫を業販し、確保した現金・空き面積の範囲で仕入れ。残りの販売能力は通常販売、従来の業販、当月末に期限に達した在庫の業販の順。月末の回収金は翌月から使用。';

function buildModel(g, cfg, notes, gaps, companyRetailShare) {
  const category = g.category;
  const config = cfg.categories?.[category] || {};
  const unitRent = cfg.rentPerTsubo / cfg.chairsPerTsubo;
  const storage = value(g.monthlyStorage, value(config.monthlyOverride,valid(config.space) ? unitRent*config.space : null));
  const space = value(g.space, value(config.space,valid(storage) && unitRent>0 ? storage/unitRent : null));
  const cost = g.meanCost;
  const history = Array.isArray(g.months) ? g.months : [];
  if (!valid(cost) || cost===0 || !(space>0) || !valid(storage) || !history.some(m=>m.atRisk>0)) return null;
  const knownExits=value(g.retailSoldUnits)+value(g.wholesaleSoldUnits);
  const retailShare=knownExits>0 ? value(g.retailSoldUnits)/knownExits : companyRetailShare;
  if(value(g.unknownSoldUnits)>0){
    if(retailShare==null) return null;
    notes.add('販売先不明の成約は、同区分の判明分の件数比で通常・業販へ配賦（区分の判明分がない場合は全体比）。');
  }
  let price = g.meanRetailPrice;
  if (!valid(price)) {
    if (!(cfg.normalCostRatio>0)) return null;
    price=cost/cfg.normalCostRatio;
    notes.add('通常成約価格の記録がない区分は平均仕入原価÷設定の通常原価率で試算。');
  }
  function expense(observed, fallback, label) {
    if(valid(observed)) return observed;
    if(valid(fallback)) return fallback;
    gaps.add(label);
    return 0;
  }
  const fee=expense(g.meanRetailFee,valid(cfg.retailFeeRate)?price*cfg.retailFeeRate:null,'通常販売手数料');
  const ship=expense(g.meanRetailShipping,cfg.retailShipping,'通常配送費');
  const prep=expense(g.meanMaintenance,cfg.maintenancePerUnit,'メンテナンス費');
  const observed = history.filter(m=>m.atRisk>0 && valid(m.retailProbability));
  const tail = observed.slice(-3);
  function blended(key) {
    const rows = tail.filter(m=>valid(m[key]));
    const exposure=sum(rows,m=>m.atRisk);
    return exposure>0 ? sum(rows,m=>m[key]*m.atRisk)/exposure : 0;
  }
  return {key:g.key||category,category,cost,space,storage,price,selling:fee+ship,prep,history,
    fallbackRetail:blended('retailProbability'),fallbackTrade:blended('wholesaleProbability'),
    tailRetail:value(g.tail?.retailProbability,blended('retailProbability')),
    tailTrade:value(g.tail?.wholesaleProbability,blended('wholesaleProbability')),
    tailUnknown:value(g.tail?.unknownProbability,blended('unknownProbability')),fallbackUnknown:blended('unknownProbability'),
    retailShare:retailShare??0,
    historicTrade:valid(g.meanWholesalePrice)?g.meanWholesalePrice:null,
    purchaseWeight:value(g.purchasedUnits)};
}

function chances(model,age,newStock,settings) {
  const obs=model.history[Math.max(0,Math.floor(age))];
  const sale=obs?.atRisk>0 && valid(obs.retailProbability) ? obs.retailProbability : age>=12?model.tailRetail:model.fallbackRetail;
  const trade=obs?.atRisk>0 && valid(obs.wholesaleProbability) ? obs.wholesaleProbability : age>=12?model.tailTrade:model.fallbackTrade;
  const unknown=obs?.atRisk>0 && valid(obs.unknownProbability)?obs.unknownProbability:age>=12?model.tailUnknown:model.fallbackUnknown;
  const retail=clamp((sale+unknown*model.retailShare)*(newStock?settings.newSaleMultiplier:1));
  return [retail,Math.min(1-retail,clamp(trade+unknown*(1-model.retailShare)))];
}

function currentStockSalePrice(row,model) {
  return valid(row.currentPrice) && row.currentPrice>0 ? Math.min(row.currentPrice,model.price) : model.price;
}

function prepare(analysis,settings) {
  const cfg={...SIMULATION_DEFAULTS,months:12,targetInventory:10500000,rentPerTsubo:5500,chairsPerTsubo:10,
    normalCostRatio:0.35,wholesaleCostRatio:1,...settings};
  const notes=new Set(), gaps=new Set(), errors=[];
  for (const key of ['months','chairsPerTsubo','wholesaleCostRatio']) if(!(Number.isFinite(cfg[key])&&cfg[key]>0)) errors.push(key);
  if(!Number.isSafeInteger(cfg.months) || cfg.months>60) errors.push('months');
  for (const key of ['targetInventory','rentPerTsubo','normalCostRatio','newSaleMultiplier','purchaseLimitMultiplier','wholesaleTransport','wholesaleFeeRate']) if(!valid(cfg[key])) errors.push(key);
  for (const key of ['initialCash','warehouseSpaces','monthlyPurchaseLimit','monthlyMaintenanceLimit','monthlySalesLimit','monthlyOtherSga','monthlyFixedRent','retailFeeRate','retailShipping','maintenancePerUnit']) {
    if(cfg[key]!=null && !valid(cfg[key])) errors.push(key);
  }
  if(cfg.wholesaleFeeRate>1||cfg.retailFeeRate>1||!['fixed','variable'].includes(cfg.storageMode)) errors.push('手数料・賃料設定');
  if(errors.length) return {errors:['設定値を確認してください（'+[...new Set(errors)].join('、')+'）。']};
  const models=new Map(), categories=new Map();
  const allGroups=analysis.groups||[], bands=analysis.bands||[];
  const retailSales=sum(allGroups,g=>value(g.retailSoldUnits));
  const knownSales=retailSales+sum(allGroups,g=>value(g.wholesaleSoldUnits));
  const companyRetailShare=knownSales>0?retailSales/knownSales:null;
  for(const g of allGroups) {
    const m=buildModel(g,cfg,notes,gaps,companyRetailShare);
    if(m) {models.set(m.key,m); categories.set(g.category,m);}
  }
  for(const g of bands) {
    if(!categories.has(g.category) || models.has(g.key)) continue;
    const m=buildModel(g,cfg,notes,gaps,companyRetailShare);
    if(m) models.set(m.key,m);
  }
  // A category includes its child price bands. The residual weight is bought at the parent rate.
  for(const m of models.values()) if(m!==categories.get(m.category)) {
    const parent=categories.get(m.category);
    parent.purchaseWeight=Math.max(0,parent.purchaseWeight-m.purchaseWeight);
  }
  const modelList=[...models.values()];
  const modelByCat=new Map([...categories].map(([c,m])=>[c,m.key]));
  const stock=[], pooled=new Map();
  let excludedQty=0, imputedQty=0, unagedQty=0, openingBook=0, openingSpaces=0, reservedUnknownBook=0, reservedUnknownSpaces=0;
  const allStock=[...(analysis.stock||[]),...(analysis.unresolvedStock||[]).map(row=>({...row,category:row.category||'未分類'}))];
  for(const row of allStock) {
    const qty=row.quantity;
    if(!(Number.isFinite(qty)&&qty>0)) {excludedQty++;continue;}
    const model=models.get(row.groupKey)||models.get(modelByCat.get(row.category));
    const cost=valid(row.purchaseCost)?row.purchaseCost:model?.cost;
    if(valid(cost)) openingBook+=qty*cost;
    const space=model?.space??row.space;
    if(valid(space)) openingSpaces+=qty*space;
    if(!model||!valid(cost)||!valid(row.ageMonths)) {
      excludedQty+=qty;
      if(!valid(row.ageMonths)) unagedQty+=qty;
      if(valid(cost)) reservedUnknownBook+=cost*qty;
      if(valid(space)) reservedUnknownSpaces+=space*qty;
      stock.push({row,qty,model:null});
      continue;
    }
    if(!valid(row.purchaseCost)) imputedQty+=qty;
    // Hazard and threshold are both constant after their last observed/simulated month.
    const age=Math.min(Math.floor(row.ageMonths),Math.max(12,model.history.length));
    const id=model.key+'\t'+age;
    const batch=pooled.get(id)||{model,age,qty:0,costMass:0,priceMass:0,fresh:false};
    batch.qty+=qty;batch.costMass+=qty*cost;batch.priceMass+=qty*currentStockSalePrice(row,model);pooled.set(id,batch);
    stock.push({row,qty,model,cost});
  }
  const opening=[...pooled.values()].map(b=>({...b,cost:b.costMass/b.qty,price:b.priceMass/b.qty}));
  const incoming=modelList.filter(m=>m.purchaseWeight>0);
  const weights=sum(incoming,m=>m.purchaseWeight);
  for(const m of incoming)m.share=m.purchaseWeight/weights;
  if(!modelList.length) return {errors:['仕入原価・保有期間・保管区分を照合できた商品の実績がありません。']};
  const tp=analysis.throughput||{};
  const purchases=value(cfg.monthlyPurchaseLimit,value(tp.purchaseUnitsPerMonth,null));
  const sales=value(cfg.monthlySalesLimit,value(tp.soldUnitsPerMonth,null));
  const maintenance=value(cfg.monthlyMaintenanceLimit,purchases);
  if(!valid(purchases)||!valid(sales)||!valid(maintenance)) return {errors:['月間仕入・整備・販売能力を設定してください。実績から推定できない項目があります。']};
  const warehouse=value(cfg.warehouseSpaces,openingSpaces);
  if(!(warehouse>0) && cfg.warehouseSpaces==null) return {errors:['倉庫容量（椅子換算）を設定してください。現在庫から推定できません。']};
  const cash=value(cfg.initialCash,Math.max(0,cfg.targetInventory-openingBook));
  const limits={cash,warehouse,purchases,maintenance,sales,book:cfg.targetInventory,
    rent:value(cfg.monthlyFixedRent,warehouse*cfg.rentPerTsubo/cfg.chairsPerTsubo)};
  if(cfg.initialCash==null) notes.add('初期仕入余力は目標在庫金額から期首棚卸原価を引いた残額。預金実残高は未使用。');
  if(cfg.warehouseSpaces==null) notes.add('倉庫容量は期首在庫が使用する椅子換算面積を仮定。');
  if(cfg.monthlyPurchaseLimit==null||cfg.monthlySalesLimit==null) notes.add('未入力の月間仕入・販売上限は、自社実績の観測期間全体の月平均数量を使用。');
  if(cfg.monthlyMaintenanceLimit==null) notes.add('整備能力は月間仕入数量を代用し、新規仕入れ1点に1枠を使用。');
  if(cfg.storageMode==='fixed'&&cfg.monthlyFixedRent==null) notes.add('固定賃料は倉庫収容面積と設定坪単価による推計。');
  if(!valid(cfg.monthlyOtherSga)) gaps.add('その他販管費');
  if(excludedQty) notes.add('条件不足の現在庫 '+excludedQty+'点を販売予測から除外し、判明した原価と占有面積は引き続き拘束。未分類品の占有面積が不明な場合、入力した倉庫容量からその分の余裕を差し引いて試算してください。');
  if(imputedQty) notes.add('個別原価不明の現在庫 '+imputedQty+'点は同区分の平均仕入原価を適用。');
  notes.add('12か月超は同区分の長期在庫の曝露期間と成約数から推定。未観測の月齢は直近最大3観測月をリスク数量で加重し、全月未観測の区分の成約確率は0として保守的に試算。新規仕入構成は実績の数量比。');
  notes.add('現在庫の通常成約単価は同区分の実績単価に、商品別に確認できた正の現在価格を上限として適用。同区分・月齢の集約では数量加重します。新規仕入品は同区分の通常成約実績単価を使用します。');
  notes.add(sourceNote);
  return {cfg,notes,gaps,models,modelByCat,categories:[...categories.keys()],incoming,opening,stock,limits,
    excludedQty,unagedQty,openingBook,openingSpaces,reservedUnknownBook,reservedUnknownSpaces};
}

const moneyFields=['revenue','retailRevenue','wholesaleRevenue','purchases','cogs','grossProfit','storage',
  'allocatedStorage','sellingCosts','maintenance','otherSga','wholesaleQty','wholesaleCogs','wholesaleProfit',
  'retailQty','boughtQty','cashRecovered','wholesaleCash','contribution'];
const emptyMetrics=()=>Object.fromEntries(moneyFields.map(key=>[key,0]));
const scale=(want,capacity)=>want>0 ? Math.min(1,Math.max(0,capacity)/want) : 1;

function reportedCosts(values,gaps) {
  const missingSale=values.retailQty>eps && (gaps.has('通常販売手数料') || gaps.has('通常配送費'));
  const missingPrep=values.boughtQty>eps && gaps.has('メンテナンス費');
  return {
    sellingCosts:missingSale?null:values.sellingCosts,
    maintenance:missingPrep?null:values.maintenance,
    otherSga:gaps.has('その他販管費')?null:values.otherSga,
    cashRecovered:missingSale?null:values.cashRecovered,
    knownCashRecovered:values.cashRecovered,
    estimatedCash:missingSale || missingPrep || gaps.has('その他販管費')
  };
}

function forecast(p, thresholds, edits={}, detail=true) {
  const cfg={...p.cfg,...edits}, limits=p.limits;
  let cash=limits.cash,lowestClosingCash=limits.cash,cashIncomplete=false;
  const groups=p.opening.map(b=>({...b}));
  const monthly=[],metrics=emptyMetrics();
  let totalInventory=0;
  const incomingCost=sum(p.incoming,m=>m.cost*m.share);
  const incomingPrep=sum(p.incoming,m=>m.prep*m.share);
  const incomingSpace=sum(p.incoming,m=>m.space*m.share);
  for(let month=1;month<=cfg.months;month++) {
    const row=emptyMetrics();
    const dueAtStart=b=>thresholds[b.model.category]!=null && b.age>=thresholds[b.model.category];
    const dueQuantity=sum(groups,b=>dueAtStart(b)?b.qty:0);
    const earlyScale=scale(dueQuantity,limits.sales);
    for(const b of groups) if(dueAtStart(b)) {
      const traded=b.qty*earlyScale, cost=traded*b.cost, revenue=cost/cfg.wholesaleCostRatio;
      const spending=revenue*cfg.wholesaleFeeRate+traded*cfg.wholesaleTransport;
      b.qty-=traded;
      row.wholesaleRevenue+=revenue;row.wholesaleQty+=traded;row.wholesaleCogs+=cost;row.cogs+=cost;
      row.sellingCosts+=spending;row.wholesaleCash+=revenue-spending;
    }
    const earlyCash=row.wholesaleCash,remainingSales=Math.max(0,limits.sales-row.wholesaleQty);
    cash+=earlyCash;
    const openingBookCost=p.reservedUnknownBook+sum(groups,b=>b.qty*b.cost);
    const openingSpace=p.reservedUnknownSpaces+sum(groups,b=>b.qty*b.model.space);
    const buy=incomingCost>0 ? Math.max(0,Math.min(limits.purchases*cfg.purchaseLimitMultiplier,limits.maintenance,
      (limits.book-openingBookCost)/incomingCost, cash/(incomingCost+incomingPrep),(limits.warehouse-openingSpace)/incomingSpace)) : 0;
    row.boughtQty=buy;
    row.purchases=buy*incomingCost;
    row.maintenance=buy*incomingPrep;
    cash-=row.purchases+row.maintenance;
    if(buy>eps) for (const model of p.incoming) {
      groups.push({model,qty:buy*model.share,age:0,cost:model.cost,price:model.price,fresh:true});
    }
    let wantRetail=0,wantHistoric=0,wantForced=0;
    for(const b of groups) {
      const stop=thresholds[b.model.category];
      const alreadyDue=stop!=null && b.age>=stop;
      const chance=chances(b.model,b.age,b.fresh,cfg);
      b.retail=alreadyDue?0:b.qty*chance[0];
      b.historic=alreadyDue?0:b.qty*chance[1];
      b.due=stop!=null && b.age+1>=stop;
      wantRetail+=b.retail;wantHistoric+=b.historic;
    }
    const retailCap=scale(wantRetail,remainingSales);
    const historicCap=scale(wantHistoric,remainingSales-wantRetail*retailCap);
    for(const b of groups) {
      b.retail*=retailCap;b.historic*=historicCap;
      b.forced=b.due?Math.max(0,b.qty-b.retail-b.historic):0;wantForced+=b.forced;
    }
    const forceCap=scale(wantForced,remainingSales-wantRetail*retailCap-wantHistoric*historicCap);
    for(const b of groups) {
      const forced=b.forced*forceCap, traded=b.historic+forced, sold=b.retail+traded;
      const wholesalePrice=b.cost/cfg.wholesaleCostRatio;
      const wholesaleSales=forced*wholesalePrice+b.historic*(b.model.historicTrade??wholesalePrice);
      const tradeSpend=wholesaleSales*cfg.wholesaleFeeRate+traded*cfg.wholesaleTransport;
      row.retailRevenue+=b.retail*b.price;row.retailQty+=b.retail;
      row.wholesaleRevenue+=wholesaleSales;row.wholesaleQty+=traded;
      row.cogs+=sold*b.cost;
      row.sellingCosts+=b.retail*b.model.selling+tradeSpend;
      row.wholesaleCogs+=traded*b.cost;row.wholesaleCash+=wholesaleSales-tradeSpend;
      // Retail/natural sales are spread through the month. Forced disposal is at month-end.
      row.allocatedStorage+=(b.qty-(b.retail+b.historic)/2)*b.model.storage;
      b.qty=Math.max(0,b.qty-sold);b.age++;
    }
    // Reserve storage costs only where the footprint of out-of-model stock is known.
    row.allocatedStorage+=p.reservedUnknownSpaces*cfg.rentPerTsubo/cfg.chairsPerTsubo;
    row.storage=cfg.storageMode==='fixed'?limits.rent:row.allocatedStorage;
    row.otherSga=value(cfg.monthlyOtherSga);
    row.revenue=row.retailRevenue+row.wholesaleRevenue;
    row.grossProfit=row.revenue-row.cogs;
    row.wholesaleProfit=row.wholesaleCash-row.wholesaleCogs;
    row.cashRecovered=row.revenue-row.sellingCosts;
    row.contribution=row.grossProfit-row.sellingCosts-row.maintenance-row.storage-row.otherSga;
    row.operatingProfit=p.gaps.size?null:row.contribution;
    cash+=row.cashRecovered-earlyCash-row.storage-row.otherSga;
    lowestClosingCash=Math.min(lowestClosingCash,cash);
    const inventory=p.reservedUnknownBook+sum(groups,b=>b.qty*b.cost);
    const occupiedSpaces=p.reservedUnknownSpaces+sum(groups,b=>b.qty*b.model.space);
    // The book cost of forced disposals stays tied up through the month-end sale.
    const forcedBook=sum(groups,b=>b.forced*forceCap*b.cost);
    totalInventory+=(openingBookCost+row.purchases+inventory+forcedBook)/2;
    for(const key of moneyFields) metrics[key]+=row[key];
    if(detail) {
      const {estimatedCash,...reported}=reportedCosts(row,p.gaps);
      cashIncomplete ||= estimatedCash;
      monthly.push({...row,...reported,month,cash:cashIncomplete?null:cash,inventory,occupiedSpaces,retailCap});
    }
    let keep=0;
    for(const group of groups)if(group.qty>eps)groups[keep++]=group;
    groups.length=keep;
  }
  metrics.averageInventory=totalInventory/cfg.months;
  metrics.turnoverMonths=metrics.cogs>eps ? metrics.averageInventory*cfg.months/metrics.cogs : null;
  metrics.costRate=metrics.revenue>eps ? metrics.cogs/metrics.revenue : null;
  metrics.operatingProfit=p.gaps.size?null:metrics.contribution;
  const {estimatedCash,...reported}=reportedCosts(metrics,p.gaps);
  Object.assign(metrics,reported);
  metrics.endingCash=estimatedCash?null:cash;
  metrics.cashShortfall=estimatedCash?null:Math.max(0,-lowestClosingCash);
  metrics.funding=lowestClosingCash < -eps?'shortfall':estimatedCash?'unverified':'funded';
  return {thresholds:{...thresholds},metrics,monthly};
}

function candidates(p,thresholds,baseline) {
  const cfg=p.cfg,limits=p.limits,first=baseline.monthly[0];
  const mixCost=sum(p.incoming,m=>m.share*(m.cost+m.prep));
  const mixSpace=sum(p.incoming,m=>m.share*m.space);
  const mixProbability=sum(p.incoming,m=>m.share*chances(m,0,true,cfg)[0]);
  const retailCap=first?.retailCap??1;
  const mixGain=sum(p.incoming,m=>{
    const retail=chances(m,0,true,cfg)[0]*retailCap;
    // Liquidation value provides a common end-of-month valuation for any surviving replacement.
    const liquidation=m.cost/cfg.wholesaleCostRatio*(1-cfg.wholesaleFeeRate)-cfg.wholesaleTransport;
    return m.share*(retail*(m.price-m.selling-liquidation)+liquidation-m.cost-m.prep-m.storage);
  });
  const buyHeadroom=Math.max(0,Math.min(limits.purchases*cfg.purchaseLimitMultiplier,limits.maintenance)-(first?.boughtQty||0));
  const salesHeadroom=Math.max(0,limits.sales-(first?.retailQty||0)-(first?.wholesaleQty||0));
  return p.stock.map(({row,model,cost,qty})=>{
    const rec=thresholds[row.category]??null,age=row.ageMonths;
    const result={id:row.id,name:row.name,category:row.category,brand:row.brand,quantity:qty,
      cost:valid(row.purchaseCost)?row.purchaseCost:cost??null,currentPrice:row.currentPrice??null,
      expectedSalePrice:model?currentStockSalePrice(row,model):null,ageMonths:age,
      recommendedMonths:rec,overdue:rec!=null && valid(age) && age>=rec,
      probability:null,cumulativeStorage:valid(age) && valid(row.monthlyStorage??model?.storage)?age*(row.monthlyStorage??model.storage):null,
      holdExpected:null,replacementExpected:null,delta:null,candidate:false};
    if(!model || !valid(age)) return result;
    const prob=chances(model,age,false,cfg)[0]*retailCap;
    const netTrade=cost/cfg.wholesaleCostRatio*(1-cfg.wholesaleFeeRate)-cfg.wholesaleTransport;
    const hold=prob*(result.expectedSalePrice-model.selling-netTrade)-model.storage;
    // Assessment is per unit. Removing it returns its previously reserved sales probability.
    const canDispose=salesHeadroom+prob>=1-eps;
    const buy=mixCost>0 && mixSpace>0 && canDispose ? Math.max(0,Math.min(netTrade/mixCost,model.space/mixSpace,buyHeadroom,
      mixProbability>0?Math.max(0,salesHeadroom+prob-1)/mixProbability:buyHeadroom)) : 0;
    const replace=buy*mixGain;
    return {...result,probability:prob,holdExpected:hold,replacementExpected:canDispose?replace:null,
      delta:canDispose?replace-hold:null,candidate:canDispose && buy>0 && replace>hold+eps};
  }).sort((a,b)=>Number(b.candidate)-Number(a.candidate)||Number(b.overdue)-Number(a.overdue)||(b.delta??-Infinity)-(a.delta??-Infinity));
}

export function runTurnoverSimulation(analysis,settings={}) {
  const p=prepare(analysis||{},settings);
  if(p.errors)return {status:'unavailable',notes:p.errors,scenarios:[],sensitivity:[],candidates:[],excluded:0,
    baseline:null,bestUniform:null,optimized:null,limits:null};
  const baseline={...forecast(p,{}),threshold:null};
  const scenarios=[];
  for(let threshold=1;threshold<=12;threshold++) {
    const policy=Object.fromEntries(p.categories.map(cat=>[cat,threshold]));
    scenarios.push({...forecast(p,policy),threshold});
  }
  // Reject a modeled deficit whenever an alternative completes the horizon under the same budget.
  // When all examined policies fall short, report the largest observed profit as a conditional reference.
  const scoreOf=metrics=>({funding:metrics.funding==='funded'?2:metrics.funding==='unverified'?1:0,
    profit:metrics.contribution});
  const better=(a,b)=>a.funding!==b.funding?a.funding>b.funding:a.profit>b.profit+1e-6;
  const betterPlan=(a,b)=>better(scoreOf(a.metrics),scoreOf(b.metrics));
  // Prefer a longer holding period if two uniform policies produce the same profit.
  const bestUniform=scenarios.slice().reverse().reduce((best,s)=>betterPlan(s,best)?s:best);
  const winner=betterPlan(bestUniform,baseline)?bestUniform:baseline;
  const choices=[null,12,11,10,9,8,7,6,5,4,3,2,1];
  const signature=policy=>p.categories.map(c=>policy[c]??0).join(',');
  const scores=new Map([baseline,...scenarios].map(s=>[signature(s.thresholds),scoreOf(s.metrics)]));
  const score=policy=>{
    const key=signature(policy);
    if(!scores.has(key))scores.set(key,scoreOf(forecast(p,policy,{},false).metrics));
    return scores.get(key);
  };
  let policy={...winner.thresholds},highest=scoreOf(winner.metrics),passes=0,converged=true;
  const exact=p.categories.length<=3;
  if(exact) {
    const visit=(index,trial)=>{
      if(index===p.categories.length){
        const profit=score(trial);
        if(better(profit,highest)){highest=profit;policy={...trial};}
        return;
      }
      for(const choice of choices){trial[p.categories[index]]=choice;visit(index+1,trial);}
    };
    visit(0,{});
  } else {
    // Independent starts reduce dependence on a single local maximum. The score always
    // comes from the shared business-wide cash, storage, preparation and sales budgets.
    const seeds=new Map([winner,baseline,bestUniform,scenarios[2]].map(s=>[signature(s.thresholds),s.thresholds]));
    for(const seed of seeds.values()) {
      const trial={...seed};
      let profit=score(trial),changed=true,n=0;
      while(changed&&n<3) {
        n++;changed=false;
        for(const cat of p.categories) {
          let selected=trial[cat]??null,best=profit;
          for(const month of choices) {
            const attempt=score({...trial,[cat]:month});
            if(better(attempt,best)){selected=month;best=attempt;}
          }
          if(better(best,profit)){trial[cat]=selected;profit=best;changed=true;}
        }
      }
      if(better(profit,highest)){highest=profit;policy={...trial};converged=!changed;passes=n;}
    }
  }
  const thresholds=Object.fromEntries(p.categories.map(cat=>[cat,policy[cat]??null]));
  const optimized={...forecast(p,thresholds),threshold:'category',passes,converged,evaluations:scores.size,searchMethod:exact?'exhaustive':'coordinate'};
  const alternatives=[...([.8,.9,1,1.1,1.2].map(rate=>({label:'業販原価率 '+Math.round(rate*100)+'%',edits:{wholesaleCostRatio:rate}}))),
    {label:'新規商品の販売確率を2割減',edits:{newSaleMultiplier:p.cfg.newSaleMultiplier*0.8}},
    {label:'仕入能力を半減',edits:{purchaseLimitMultiplier:p.cfg.purchaseLimitMultiplier*0.5}},
    {label:'販売確率2割減・仕入能力半減',edits:{newSaleMultiplier:p.cfg.newSaleMultiplier*0.8,purchaseLimitMultiplier:p.cfg.purchaseLimitMultiplier*0.5}}];
  const sensitivity=alternatives.map(({label,edits})=>{
    const fixed=forecast(p,thresholds,edits,false),comparison=forecast(p,{},edits,false);
    return {label,wholesaleCostRatio:edits.wholesaleCostRatio??p.cfg.wholesaleCostRatio,
      newSaleMultiplier:edits.newSaleMultiplier??p.cfg.newSaleMultiplier,purchaseLimitMultiplier:edits.purchaseLimitMultiplier??p.cfg.purchaseLimitMultiplier,
      metrics:fixed.metrics,baselineProfit:comparison.metrics.operatingProfit,delta:fixed.metrics.contribution-comparison.metrics.contribution};
  });
  p.notes.add('業販原価率は仕入原価÷業販売価。資金回収額は売上から販売手数料・搬送費を引いた入金額。既発生の仕入代や修理代は将来の保有判断に再計上しません。');
  p.notes.add('個別判断は1点単位。同額の業販手取り・同面積で実績構成の商品を再仕入れする翌月の期待値を計算し、既存計画の残り能力で制限。各候補を同時に処分できることは保証しません。');
  p.notes.add('カテゴリー別は'+(exact?'従来と1〜12か月の全組み合わせを比較':'複数の初期方針から座標探索（各最大3巡）。全組み合わせの最適性は未検証')+'。評価した方針 '+scores.size+'通り。感度分析はこの方針を固定し、同条件の従来案と比較。');
  p.notes.add('同じ資金条件で月末残高が不足しない方針を優先し、その中で利益を比較します。検討した全方針で月末資金が不足するときは、資金手当てを前提にした比較参考案です。');
  if(p.gaps.size)p.notes.add('未計測の費用：'+[...p.gaps].join('・')+'。判明費用控除後の利益で参考比較し、営業利益額は未確定。');
  return {status:p.gaps.size||p.excludedQty?'provisional':'ok',notes:[...p.notes],missingCosts:[...p.gaps],excluded:p.excludedQty,
    optimizationBasis:p.gaps.size?'contribution':'operatingProfit',limits:p.limits,baseline,scenarios,bestUniform,optimized,
    sensitivity,candidates:candidates(p,thresholds,baseline)};
}
