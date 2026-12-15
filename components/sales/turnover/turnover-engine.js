import {matchingProductProfiles} from './turnover-stats.js';
// All prices are per unit (JPY), rates are fractions, space is in dining-chair equivalents.
// Fractional quantities are expectations across the portfolio, not orders to execute.
export const SIMULATION_DEFAULTS = {
  initialCash:null, warehouseSpaces:null, monthlyPurchaseLimit:null, monthlyMaintenanceLimit:null,
  monthlySalesLimit:null, monthlyOtherSga:null, monthlyFixedRent:null, storageMode:'fixed',
  retailFeeRate:null, retailShipping:null, maintenancePerUnit:null, wholesaleFeeRate:0,
  wholesaleTransport:0, newSaleMultiplier:1, purchaseLimitMultiplier:1,
  procurementDays:null, preparationDays:null, retailSettlementDays:null, wholesaleSettlementDays:null, monthlyLossRate:null, recoverySource:'observed'
};
const valid = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const value = (n, fallback=0) => valid(n) ? n : fallback;
const clamp = n => Math.max(0,Math.min(1,n));
const sum = (rows,fn) => rows.reduce((total,row)=>total+fn(row),0);
const eps = 1e-8;
const DAYS_PER_MONTH=365.2425/12;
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
    tailLoss:value(g.tail?.disposalProbability)+value(g.tail?.giveawayProbability),fallbackLoss:blended('disposalProbability')+blended('giveawayProbability'),
    retailShare:retailShare??0,
    historicTrade:valid(g.meanWholesalePrice)?g.meanWholesalePrice:null,
    recovery:g.wholesaleRecovery||g.channels?.wholesale||null, recoveryBySaleAge:g.wholesaleBySaleAge||[],
    leadTimeDistribution:g.leadTimeDistribution||g.prepDelay?.leadTimeDistribution||null,
    purchaseWeight:value(g.purchasedUnits)};
}

function pairedReceipt(r,cost,cfg) {
  const netRatio=r?.netCostRatio??r?.netRecoveryCostRatio;
  const grossRatio=r?.grossCostRatio??r?.grossRecoveryCostRatio;
  const useObserved=cfg.recoverySource!=='assumed';
  if(useObserved&&Number.isFinite(netRatio)){
    const sameSampleGross=r?.netSampleGrossCostRatio??grossRatio;
    return {gross:cost*Math.max(0,netRatio,value(sameSampleGross,netRatio)),net:cost*netRatio,source:'observed-net'};
  }
  if(useObserved&&valid(grossRatio)){
    const gross=cost*grossRatio;
    return {gross,net:gross*(1-cfg.wholesaleFeeRate)-cfg.wholesaleTransport,source:'observed-gross-assumed-costs'};
  }
  const gross=cost/cfg.wholesaleCostRatio;
  return {gross,net:gross*(1-cfg.wholesaleFeeRate)-cfg.wholesaleTransport,source:'assumed-cost-ratio'};
}
function supportedRecovery(sample) {
  if(!sample)return null;
  const net=sample.recoveryNetRecordCount??sample.netRecoveryRecordCount;
  const gross=sample.recoveryGrossRecordCount;
  const netRatio=net!=null&&net<5?null:sample.netCostRatio??sample.netRecoveryCostRatio;
  const grossRatio=gross!=null&&gross<5?null:sample.grossCostRatio??sample.grossRecoveryCostRatio;
  if(!Number.isFinite(netRatio)&&!valid(grossRatio))return null;
  return {netCostRatio:netRatio,grossCostRatio:grossRatio,netSampleGrossCostRatio:sample.netSampleGrossCostRatio};
}
const recoveryAges=[0,1,2,3,4,6,12];
function configureRecovery(model,category,analysis) {
  const scopes=[model,category,{recovery:analysis.channels?.wholesale,recoveryBySaleAge:analysis.wholesaleBySaleAge}].filter(Boolean);
  model.generalReceipt=scopes.map(s=>supportedRecovery(s.recovery)).find(Boolean)??null;
  model.ageReceipts=recoveryAges.map(age=>scopes.map(s=>supportedRecovery(s.recoveryBySaleAge?.find(r=>r.fromMonths===age))).find(Boolean)??model.generalReceipt);
}
function recoveryPerUnit(model,cost,cfg,age) {
  const index=age>=12?6:age>=6?5:age>=4?4:age>=3?3:age>=2?2:age>=1?1:0;
  const sample=Number.isFinite(age)&&age>=0&&model.ageReceipts?model.ageReceipts[index]:model.generalReceipt;
  return pairedReceipt(sample===undefined?model.recovery:sample,cost,cfg);
}
function intakeDistribution(model,cfg) {
  if(cfg.procurementDays!=null||cfg.preparationDays!=null)return [{days:value(cfg.procurementDays)+value(cfg.preparationDays),weight:1}];
  if(model._intakeDistribution)return model._intakeDistribution;
  const observed=(model.leadTimeDistribution||[]).filter(x=>valid(x.days)&&valid(x.weight)&&x.weight>0).sort((a,b)=>a.days-b.days);
  const total=sum(observed,x=>x.weight);
  if(!(total>0))return [{days:0,weight:1}];
  const zero=sum(observed,x=>x.days===0?x.weight:0),positive=observed.filter(x=>x.days>0);
  const buckets=zero>0?[{days:0,weight:zero/total}]:[];
  const target=(total-zero)/4;let mass=0,moment=0;
  for(const x of positive){let left=x.weight;while(left>eps){const take=Math.min(left,Math.max(eps,target-mass));mass+=take;moment+=take*x.days;left-=take;if(mass>=target-eps){buckets.push({days:moment/mass,weight:mass/total});mass=0;moment=0;}}}
  if(mass>eps)buckets.push({days:moment/mass,weight:mass/total});
  model._intakeDistribution=buckets;
  return buckets;
}

function chances(model,age,newStock,settings,duration=1) {
  if(!Number.isFinite(age)||age+duration<=eps)return [0,0,0];
  // A fractional interval may cross observed month boundaries. Integrate each
  // competing-risk segment, instead of assigning the whole interval its first bin.
  let cursor=Math.max(0,age),end=age+duration,survival=1,retailExit=0,tradeExit=0,lossExit=0;
  while(cursor<end-eps){
    const bin=Math.max(0,Math.floor(cursor+eps));
    const span=Math.min(end,bin+1)-cursor;
    if(!(span>eps)){cursor=bin+1;continue;}
    const obs=model.history[bin];
    const sale=obs?.atRisk>0&&valid(obs.retailProbability)?obs.retailProbability:bin>=12?model.tailRetail:model.fallbackRetail;
    const trade=obs?.atRisk>0&&valid(obs.wholesaleProbability)?obs.wholesaleProbability:bin>=12?model.tailTrade:model.fallbackTrade;
    const unknown=obs?.atRisk>0&&valid(obs.unknownProbability)?obs.unknownProbability:bin>=12?model.tailUnknown:model.fallbackUnknown;
    const retail=clamp((sale+unknown*model.retailShare)*(newStock?settings.newSaleMultiplier:1));
    const wholesale=Math.min(1-retail,clamp(trade+unknown*(1-model.retailShare)));
    const observedLoss=obs?.atRisk>0?value(obs.disposalProbability)+value(obs.giveawayProbability):bin>=12?model.tailLoss:model.fallbackLoss;
    const loss=Math.min(1-retail-wholesale,clamp(observedLoss));
    const total=retail+wholesale+loss,event=total>0?1-Math.pow(1-total,span):0;
    if(total>0){retailExit+=survival*event*retail/total;tradeExit+=survival*event*wholesale/total;lossExit+=survival*event*loss/total;}
    survival*=1-event;cursor+=span;
  }
  return [retailExit,tradeExit,lossExit];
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
  for (const key of ['initialCash','warehouseSpaces','monthlyPurchaseLimit','monthlyMaintenanceLimit','monthlySalesLimit','monthlyOtherSga','monthlyFixedRent','retailFeeRate','retailShipping','maintenancePerUnit','procurementDays','preparationDays','retailSettlementDays','wholesaleSettlementDays','monthlyLossRate']) {
    if(cfg[key]!=null && !valid(cfg[key])) errors.push(key);
  }
  if(cfg.monthlyLossRate>1) errors.push('monthlyLossRate');
  if(!['observed','assumed'].includes(cfg.recoverySource))errors.push('recoverySource');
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
  for(const m of modelList){
    configureRecovery(m,categories.get(m.category),analysis);
    if(!m.leadTimeDistribution)m.leadTimeDistribution=analysis.prepDelay?.leadTimeDistribution||null;
  }
  if(modelList.some(m=>recoveryPerUnit(m,m.cost,cfg).source!=='observed-net'))notes.add('業販手取りの原価比は対応する実売上・原価・手数料・配送費が揃った観測を優先。未観測は業販原価率・設定費用による未検証仮定。個別区分がなければ自社全体の対応標本を代用。');
  const profiles=(analysis.productProfiles||[]).map(g=>{
    const m=buildModel(g,cfg,notes,gaps,companyRetailShare);
    if(!m)return null;
    const parent=categories.get(g.category);
    m.purchaseWeight=0;configureRecovery(m,parent,analysis);m.leadTimeDistribution??=parent?.leadTimeDistribution;
    return {match:g.match||{},specificity:g.specificity||0,recordCount:g.recordCount||0,model:m};
  }).filter(Boolean).sort((a,b)=>b.specificity-a.specificity);
  const modelByCat=new Map([...categories].map(([c,m])=>[c,m.key]));
  const stock=[], pooled=new Map();
  let excludedQty=0, imputedQty=0, unagedQty=0, openingBook=0, openingSpaces=0, reservedUnknownBook=0, reservedUnknownSpaces=0;
  const allStock=[...(analysis.stock||[]),...(analysis.unresolvedStock||[]).map(row=>({...row,category:row.category||'未分類'}))];
  for(const row of allStock) {
    const qty=row.quantity;
    if(!(Number.isFinite(qty)&&qty>0)) {excludedQty++;continue;}
    const profile=matchingProductProfiles(profiles,row)[0];
    const model=profile?.model||models.get(row.groupKey)||models.get(modelByCat.get(row.category));
    const cost=valid(row.purchaseCost)?row.purchaseCost:model?.cost;
    if(valid(cost)) openingBook+=qty*cost;
    const space=model?.space??row.space;
    if(valid(space)) openingSpaces+=qty*space;
    const saleAge=Object.hasOwn(row,'saleAgeMonths')?row.saleAgeMonths:row.ageMonths;
    const staging=valid(row.stagingDays)?row.stagingDays:null;
    const awaitingListing=saleAge==null && (Object.hasOwn(row,'saleAgeMonths')||row.listingDate===null||row.listed===false);
    if(!model||!valid(cost)||(!valid(saleAge)&&!awaitingListing)) {
      excludedQty+=qty;
      if(!valid(row.ageMonths)) unagedQty+=qty;
      if(valid(cost)) reservedUnknownBook+=cost*qty;
      if(valid(space)) reservedUnknownSpaces+=space*qty;
      stock.push({row,qty,model:null});
      continue;
    }
    if(!valid(row.purchaseCost)) imputedQty+=qty;
    // Hazard and threshold are both constant after their last observed/simulated month.
    const age=awaitingListing?(staging==null?-Infinity:-staging/DAYS_PER_MONTH):Math.min(saleAge,Math.max(12,model.history.length));
    const id=model.key+'\t'+age;
    const batch=pooled.get(id)||{batchKey:id,model,age,qty:0,costMass:0,priceMass:0,fresh:false};
    batch.qty+=qty;batch.costMass+=qty*cost;batch.priceMass+=qty*currentStockSalePrice(row,model);pooled.set(id,batch);
    stock.push({row,qty,model,cost,batchKey:id,saleAge,staging});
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
  for(const key of ['procurementDays','preparationDays','retailSettlementDays','wholesaleSettlementDays']) if(cfg[key]==null)notes.add(key+'：入力・観測がない部分は0日を置く未検証仮定。観測された仕入→出品日数がある区分はそちらを使用。');
  if(cfg.monthlyLossRate==null)notes.add('紛失・破損等の月間損失率は未観測のため0を仮定。未売却在庫は期末に業販手取りで別途評価。');
  notes.add('入金は月次で管理。正の入金待ちは次の仕入境界まで再投資しない保守的な近似。仕入・整備・出品待ちは販売できる月内割合へ反映。');
  notes.add('観測された仕入→出品日数は0日を分離し、正の日数を同じ数量重みの4区間へ集約（各区間の加重平均日数）。全体の数量と平均日数を保持する近似。');
  notes.add(sourceNote);
  return {cfg,notes,gaps,models,modelByCat,categories:[...categories.keys()],incoming,opening,stock,limits,
    excludedQty,unagedQty,openingBook,openingSpaces,reservedUnknownBook,reservedUnknownSpaces};
}

const moneyFields=['revenue','retailRevenue','wholesaleRevenue','purchases','cogs','grossProfit','storage',
  'allocatedStorage','sellingCosts','maintenance','otherSga','wholesaleQty','wholesaleCogs','wholesaleProfit',
  'retailQty','boughtQty','cashRecovered','wholesaleCash','contribution','inventoryLoss','lostQty'];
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
  p.checkpoint?.();
  const cfg={...p.cfg,...edits}, limits=p.limits,step=cfg.stepMonths||1;
  let cash=limits.cash,lowestClosingCash=limits.cash,cashIncomplete=false;
  const receivables=[];
  const collect=month=>{for(const entry of receivables)if(!entry.paid&&entry.month<=month){cash+=entry.amount;entry.paid=true;}};
  const settle=(amount,month,days,atStart=false)=>{
    const due=month+(atStart?0:step)+value(days)/DAYS_PER_MONTH;
    if(!(days>0))cash+=amount;else receivables.push({amount,month:due,paid:false});
  };
  // Keep opening and arriving cohorts in the same fixed shape. Policy/A-B searches
  // replay this hot loop thousands of times; adding fields later deoptimizes it.
  const groups=p.opening.map(b=>({model:b.model,age:b.age,qty:b.qty,cost:b.cost,price:b.price,fresh:b.fresh,
    forceNow:b.forceNow,retail:0,historic:0,expectedLoss:0,due:false,forced:0}));
  const monthly=[],metrics=emptyMetrics();
  let totalInventory=0,budgetMonth=-1,boughtThisMonth=0,soldThisMonth=0;
  const incomingCost=sum(p.incoming,m=>m.cost*m.share);
  const incomingPrep=sum(p.incoming,m=>m.prep*m.share);
  const incomingSpace=sum(p.incoming,m=>m.space*m.share);
  for(let tick=0;tick<Math.round(cfg.months/step);tick++) {
    p.checkpoint?.();
    const month=1+tick*step;
    const calendarMonth=Math.floor(tick*step+eps);
    if(calendarMonth!==budgetMonth){budgetMonth=calendarMonth;boughtThisMonth=0;soldThisMonth=0;}
    const availableSales=Math.max(0,limits.sales-soldThisMonth);
    const row=emptyMetrics();
    collect(month);
    lowestClosingCash=Math.min(lowestClosingCash,cash);
    const dueAtStart=b=>b.forceNow || (thresholds[b.model.category]!=null && b.age+eps>=thresholds[b.model.category]);
    const dueQuantity=sum(groups,b=>dueAtStart(b)?b.qty:0);
    const earlyScale=scale(dueQuantity,availableSales);
    for(const b of groups) if(dueAtStart(b)) {
      const traded=b.qty*earlyScale, cost=traded*b.cost, recovery=recoveryPerUnit(b.model,b.cost,cfg,b.age), revenue=traded*recovery.gross;
      const spending=traded*(recovery.gross-recovery.net);
      b.qty-=traded;
      row.wholesaleRevenue+=revenue;row.wholesaleQty+=traded;row.wholesaleCogs+=cost;row.cogs+=cost;
      row.sellingCosts+=spending;row.wholesaleCash+=revenue-spending;
    }
    const earlyCash=row.wholesaleCash,remainingSales=Math.max(0,availableSales-row.wholesaleQty);
    settle(earlyCash,month,cfg.wholesaleSettlementDays,true);
    lowestClosingCash=Math.min(lowestClosingCash,cash);
    const openingBookCost=p.reservedUnknownBook+sum(groups,b=>b.qty*b.cost);
    const openingSpace=p.reservedUnknownSpaces+sum(groups,b=>b.qty*b.model.space);
    const buy=incomingCost>0 ? Math.max(0,Math.min(Math.max(0,limits.purchases*cfg.purchaseLimitMultiplier-boughtThisMonth),Math.max(0,limits.maintenance-boughtThisMonth),
      (limits.book-openingBookCost)/incomingCost, cash/(incomingCost+incomingPrep),(limits.warehouse-openingSpace)/incomingSpace)) : 0;
    row.boughtQty=buy;
    boughtThisMonth+=buy;
    row.purchases=buy*incomingCost;
    row.maintenance=buy*incomingPrep;
    cash-=row.purchases+row.maintenance;
    lowestClosingCash=Math.min(lowestClosingCash,cash);
    if(buy>eps) for (const model of p.incoming) {
      for(const gap of intakeDistribution(model,cfg))groups.push({model,age:-gap.days/DAYS_PER_MONTH,qty:buy*model.share*gap.weight,
        cost:model.cost,price:model.price,fresh:true,forceNow:undefined,retail:0,historic:0,expectedLoss:0,due:false,forced:0});
    }
    let wantRetail=0,wantHistoric=0,wantForced=0;
    for(const b of groups) {
      const stop=thresholds[b.model.category];
      const alreadyDue=b.forceNow || (stop!=null && b.age+eps>=stop);
      const chance=chances(b.model,b.age,b.fresh,cfg,step);
      b.retail=alreadyDue?0:b.qty*chance[0];
      b.historic=alreadyDue?0:b.qty*chance[1];
      b.expectedLoss=alreadyDue?0:b.qty*value(chance[2]);
      b.due=b.forceNow || (stop!=null && b.age+step+eps>=stop);
      wantRetail+=b.retail;wantHistoric+=b.historic;
    }
    const retailCap=scale(wantRetail,remainingSales);
    const historicCap=scale(wantHistoric,remainingSales-wantRetail*retailCap);
    for(const b of groups) {
      b.retail*=retailCap;b.historic*=historicCap;
      // Natural exits and configured shrinkage happen before a month-end
      // deadline. Liquidation cannot turn those losses into saleable stock.
      const afterNatural=Math.max(0,b.qty-b.retail-b.historic);
      b.expectedLoss=Math.min(afterNatural,b.expectedLoss);
      b.expectedLoss+=(afterNatural-b.expectedLoss)*(1-Math.pow(1-value(cfg.monthlyLossRate),step));
      b.forced=b.due?Math.max(0,b.qty-b.retail-b.historic-b.expectedLoss):0;wantForced+=b.forced;
    }
    const forceCap=scale(wantForced,remainingSales-wantRetail*retailCap-wantHistoric*historicCap);
    for(const b of groups) {
      const forced=b.forced*forceCap, traded=b.historic+forced, sold=b.retail+traded;
      const recovery=recoveryPerUnit(b.model,b.cost,cfg,b.age+step);
      const wholesaleSales=traded*recovery.gross;
      const tradeSpend=traded*(recovery.gross-recovery.net);
      row.retailRevenue+=b.retail*b.price;row.retailQty+=b.retail;
      row.wholesaleRevenue+=wholesaleSales;row.wholesaleQty+=traded;
      row.cogs+=sold*b.cost;
      row.sellingCosts+=b.retail*b.model.selling+tradeSpend;
      row.wholesaleCogs+=traded*b.cost;row.wholesaleCash+=wholesaleSales-tradeSpend;
      // Retail/natural sales are spread through the month. Forced disposal is at month-end.
      row.allocatedStorage+=(b.qty-(b.retail+b.historic)/2)*b.model.storage*step;
      b.qty=Math.max(0,b.qty-sold);
      const lost=Math.min(b.qty,b.expectedLoss);b.qty-=lost;
      row.lostQty+=lost;row.inventoryLoss+=lost*b.cost;
      b.age+=step;
    }
    // Reserve storage costs only where the footprint of out-of-model stock is known.
    row.allocatedStorage+=p.reservedUnknownSpaces*cfg.rentPerTsubo/cfg.chairsPerTsubo*step;
    row.storage=cfg.storageMode==='fixed'?limits.rent*step:row.allocatedStorage;
    row.otherSga=value(cfg.monthlyOtherSga)*step;
    soldThisMonth+=row.retailQty+row.wholesaleQty;
    row.revenue=row.retailRevenue+row.wholesaleRevenue;
    row.grossProfit=row.revenue-row.cogs;
    row.wholesaleProfit=row.wholesaleCash-row.wholesaleCogs;
    row.cashRecovered=row.revenue-row.sellingCosts;
    row.contribution=row.grossProfit-row.sellingCosts-row.maintenance-row.storage-row.otherSga-row.inventoryLoss;
    row.operatingProfit=p.gaps.size?null:row.contribution;
    settle(row.retailRevenue-sum(groups,b=>b.retail*b.model.selling),month,cfg.retailSettlementDays);
    settle(row.wholesaleCash-earlyCash,month,cfg.wholesaleSettlementDays);
    collect(month+step);
    cash-=row.storage+row.otherSga;
    lowestClosingCash=Math.min(lowestClosingCash,cash);
    const inventory=p.reservedUnknownBook+sum(groups,b=>b.qty*b.cost);
    const occupiedSpaces=p.reservedUnknownSpaces+sum(groups,b=>b.qty*b.model.space);
    // The book cost of forced disposals stays tied up through the month-end sale.
    const forcedBook=sum(groups,b=>b.forced*forceCap*b.cost);
    totalInventory+=(openingBookCost+row.purchases+inventory+forcedBook)/2*step;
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
  metrics.forcedOpeningRemaining=sum(groups,b=>b.forceNow?b.qty:0);
  metrics.endingInventory=p.reservedUnknownBook+sum(groups,b=>b.qty*b.cost);
  metrics.endingReceivables=sum(receivables,r=>r.paid?0:r.amount);
  metrics.endingKnownTerminalNet=sum(groups,b=>b.qty*recoveryPerUnit(b.model,b.cost,cfg,b.age).net);
  metrics.endingTerminalNet=p.excludedQty>eps?null:metrics.endingKnownTerminalNet;
  metrics.endingRecoverableWealth=cash+metrics.endingReceivables+metrics.endingKnownTerminalNet;
  metrics.terminalValuationComplete=p.excludedQty<=eps;
  metrics.openingKnownTerminalNet=sum(p.opening,b=>b.qty*recoveryPerUnit(b.model,b.cost,cfg,b.age).net);
  metrics.terminalReserveChange=(metrics.endingKnownTerminalNet-(metrics.endingInventory-p.reservedUnknownBook))-(metrics.openingKnownTerminalNet-(p.openingBook-p.reservedUnknownBook));
  metrics.economicContribution=metrics.endingRecoverableWealth-limits.cash-metrics.openingKnownTerminalNet;
  metrics.economicProfit=p.gaps.size||!metrics.terminalValuationComplete?null:metrics.economicContribution;
  metrics.averageInventory=totalInventory/cfg.months;
  metrics.turnoverMonths=metrics.cogs>eps ? metrics.averageInventory*cfg.months/metrics.cogs : null;
  metrics.costRate=metrics.revenue>eps ? metrics.cogs/metrics.revenue : null;
  metrics.operatingProfit=p.gaps.size?null:metrics.contribution;
  const {estimatedCash,...reported}=reportedCosts(metrics,p.gaps);
  Object.assign(metrics,reported);
  metrics.endingCash=estimatedCash?null:cash;
  metrics.cashShortfall=estimatedCash?null:Math.max(0,-lowestClosingCash);
  const resourceInferred=cfg.initialCash==null||cfg.warehouseSpaces==null||cfg.monthlyPurchaseLimit==null||cfg.monthlyMaintenanceLimit==null||cfg.monthlySalesLimit==null||p.excludedQty>eps;
  metrics.funding=lowestClosingCash < -eps?'shortfall':estimatedCash||resourceInferred?'unverified':'funded';
  return {thresholds:{...thresholds},metrics,monthly};
}

// Both paths own the same item at time zero. Recovery of that capital is never earnings.
// Removing the target from a common background exposes purchases that would happen anyway.
function candidates(p,thresholds) {
  const cache=new Map(),hold=new Map();
  for(const months of [1,3])hold.set(months,forecast(p,{}, {months,stepMonths:0.1},false));
  return p.stock.map(({row,model,cost,qty,batchKey,saleAge,staging})=>{
    const age=row.ageMonths,rec=thresholds[row.category]??null;
    const result={id:row.id,name:row.name,category:row.category,brand:row.brand,quantity:qty,
      cost:valid(row.purchaseCost)?row.purchaseCost:cost??null,currentPrice:row.currentPrice??null,
      expectedSalePrice:model?currentStockSalePrice(row,model):null,ageMonths:age,saleAgeMonths:saleAge??null,
      recommendedMonths:rec,overdue:rec!=null&&valid(saleAge)&&saleAge>=rec,
      probability:null,cumulativeStorage:valid(age)&&valid(row.monthlyStorage??model?.storage)?age*(row.monthlyStorage??model.storage):null,
      holdExpected:null,replacementExpected:null,delta:null,candidate:false,comparisons:[]};
    if(!model||!batchKey||!(qty>=1))return result;
    const unitPrice=currentStockSalePrice(row,model),initialRecovery=recoveryPerUnit(model,cost,p.cfg,saleAge);
    const key=[batchKey,cost,unitPrice,valid(row.purchaseCost)].join('|');
    if(!cache.has(key)){
      const opening=p.opening.map(b=>({...b}));
      const target=opening.find(b=>b.batchKey===batchKey);
      if(!target){cache.set(key,[]);return result;}
      const targetAge=target.age;
      const remaining=target.qty-1;
      if(remaining>eps){target.cost=(target.cost*target.qty-cost)/remaining;target.price=(target.price*target.qty-unitPrice)/remaining;target.qty=remaining;}
      else opening.splice(opening.indexOf(target),1);
      const absent={...p,opening};
      const switchPlan={...p,opening:[...opening,{model,qty:1,age:targetAge,cost,price:unitPrice,fresh:false,forceNow:true}]};
      const comparisons=[1,3].map(months=>{
        const opts={months,stepMonths:0.1};
        const a=hold.get(months).metrics,b=forecast(switchPlan,{},opts,false).metrics,c=forecast(absent,{},opts,false).metrics;
        const holdExpected=a.endingRecoverableWealth-c.endingRecoverableWealth-initialRecovery.net;
        const replacementExpected=b.endingRecoverableWealth-c.endingRecoverableWealth-initialRecovery.net;
        const assumptions=[];
        if(initialRecovery.source!=='observed-net')assumptions.push('業販手取りは'+(initialRecovery.source==='observed-gross-assumed-costs'?'実売上原価比と仮定費用':'設定原価率による仮定'));
        if(!model.leadTimeDistribution&&p.cfg.procurementDays==null&&p.cfg.preparationDays==null)assumptions.push('仕入・整備・出品待ち0日を仮定');
        for(const k of ['retailSettlementDays','wholesaleSettlementDays'])if(p.cfg[k]==null)assumptions.push(k+'=0日の未検証仮定');
        if(p.cfg.monthlyLossRate==null)assumptions.push('未観測の破損・紛失率0を仮定');
        if(!valid(saleAge))assumptions.push(staging==null?'出品日・残り整備日数不明の在庫は通常成約を見込まない':'出品前の残り日数を適用');
        if(p.gaps.size)assumptions.push('未確認費用：'+[...p.gaps].join('・'));
        if(p.cfg.initialCash==null)assumptions.push('開始現金は目標在庫額との差額からの仮定');
        if(p.cfg.warehouseSpaces==null)assumptions.push('面積上限は現在庫占有面積を代用');
        if(p.cfg.monthlyPurchaseLimit==null||p.cfg.monthlyMaintenanceLimit==null||p.cfg.monthlySalesLimit==null)assumptions.push('人員・仕入・整備・販売能力は実績平均による仮定');
        if(p.excludedQty)assumptions.push('予測対象外在庫・未確認面積あり');
        if(!valid(row.purchaseCost))assumptions.push('個別原価は区分平均による代用');
        assumptions.push('約3日刻みの期待数量計算。各候補は単独で比較し同時実行は未検証');
        const verifiedResources=p.cfg.initialCash!=null&&p.cfg.warehouseSpaces!=null&&p.cfg.monthlyPurchaseLimit!=null&&p.cfg.monthlyMaintenanceLimit!=null&&p.cfg.monthlySalesLimit!=null&&!p.excludedQty&&valid(row.purchaseCost)&&valid(saleAge);
        const funding=a.funding==='shortfall'||b.funding==='shortfall'?'shortfall':!verifiedResources||a.funding==='unverified'||b.funding==='unverified'?'unverified':'funded';
        const feasible=b.forcedOpeningRemaining<eps;
        return {months,holdExpected,replacementExpected,delta:replacementExpected-holdExpected,
          initialRecovery:initialRecovery.net,recoveryBasis:initialRecovery.source,
          holdTerminalNet:a.endingKnownTerminalNet-c.endingKnownTerminalNet,
          replacementTerminalNet:b.endingKnownTerminalNet-c.endingKnownTerminalNet,
          holdReceivables:a.endingReceivables-c.endingReceivables,replacementReceivables:b.endingReceivables-c.endingReceivables,
          incrementalPurchasedQty:b.boughtQty-a.boughtQty,holdPurchasedQty:a.boughtQty,replacementPurchasedQty:b.boughtQty,
          holdCashShortfall:a.cashShortfall,replacementCashShortfall:b.cashShortfall,
          funding,feasible,assumptions,conditional:assumptions.length>1||funding!=='funded'||!feasible};
      });
      cache.set(key,comparisons);
    }
    const comparisons=cache.get(key),one=comparisons[0];
    const exposure=model.history[Math.max(0,Math.floor(saleAge??0))];
    return {...result,...(one?{holdExpected:one.holdExpected,replacementExpected:one.replacementExpected,delta:one.delta}:{}),
      comparisons,probability:valid(saleAge)?chances(model,saleAge,false,p.cfg)[0]:null,
      probabilitySupport:{atRisk:exposure?.atRisk??0,basis:exposure?.atRisk>0?'observed-age-bin':'pooled-tail',individualCalibrated:false},
      candidate:!!one&&one.feasible&&one.funding==='funded'&&one.delta>eps};
  }).sort((a,b)=>Number(b.candidate)-Number(a.candidate)||Number(b.overdue)-Number(a.overdue)||(b.delta??-Infinity)-(a.delta??-Infinity));
}

export function estimateWholesaleReceipt(recoveryStats,unitCost,cfg={}) {
  const result=recoveryPerUnit({recovery:recoveryStats},unitCost,{wholesaleCostRatio:1,wholesaleFeeRate:0,wholesaleTransport:0,...cfg});
  return {...result,basis:result.source,supported:result.source==='observed-net'};
}
// A bounded public entry point for time-forward validation; no policy search or future data.
export function evaluateTurnoverPolicy(analysis,settings={},thresholds={}) {
  const p=prepare(analysis||{},settings);
  if(p.errors)return {status:'unavailable',notes:p.errors,metrics:null,monthly:[]};
  return {...forecast(p,thresholds),status:p.gaps.size||p.excludedQty?'provisional':'ok',notes:[...p.notes],missingCosts:[...p.gaps]};
}
export function compareTurnoverDecisions(analysis,settings={},thresholds={}) {
  const p=prepare(analysis||{},settings);
  return p.errors?[]:candidates(p,thresholds);
}

export function runTurnoverSimulation(analysis,settings={},runtime={}) {
  runtime.checkpoint?.();
  const p=prepare(analysis||{},settings);
  p.checkpoint=runtime.checkpoint;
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
    profit:metrics.economicContribution});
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
  const alternatives=[...([.8,.9,1,1.1,1.2].map(rate=>({label:'業販原価率 '+Math.round(rate*100)+'%',edits:{wholesaleCostRatio:rate,recoverySource:'assumed'}}))),
    {label:'新規商品の販売確率を2割減',edits:{newSaleMultiplier:p.cfg.newSaleMultiplier*0.8}},
    {label:'仕入能力を半減',edits:{purchaseLimitMultiplier:p.cfg.purchaseLimitMultiplier*0.5}},
    {label:'販売確率2割減・仕入能力半減',edits:{newSaleMultiplier:p.cfg.newSaleMultiplier*0.8,purchaseLimitMultiplier:p.cfg.purchaseLimitMultiplier*0.5}}];
  const sensitivity=alternatives.map(({label,edits})=>{
    const fixed=forecast(p,thresholds,edits,false),comparison=forecast(p,{},edits,false);
    return {label,wholesaleCostRatio:edits.wholesaleCostRatio??p.cfg.wholesaleCostRatio,
      newSaleMultiplier:edits.newSaleMultiplier??p.cfg.newSaleMultiplier,purchaseLimitMultiplier:edits.purchaseLimitMultiplier??p.cfg.purchaseLimitMultiplier,
      metrics:fixed.metrics,baselineProfit:comparison.metrics.operatingProfit,
      baselineEconomicProfit:comparison.metrics.economicProfit,baselineEconomicContribution:comparison.metrics.economicContribution,
      accountingDelta:fixed.metrics.operatingProfit!=null&&comparison.metrics.operatingProfit!=null?fixed.metrics.operatingProfit-comparison.metrics.operatingProfit:null,
      delta:fixed.metrics.economicContribution-comparison.metrics.economicContribution};
  });
  p.notes.add('業販原価率は仕入原価÷業販売価。資金回収額は売上から販売手数料・搬送費を引いた入金額。既発生の仕入代や修理代は将来の保有判断に再計上しません。');
  p.notes.add('個別判断は1点単位で1か月・3か月の同一期限を比較。両案とも同じ現在庫・現金・人員・面積から開始し、回収資本を収益から除く。既存計画でも仕入れる分を入替の利益へ加算せず、期末未売却在庫は両案とも業販手取りで評価。家賃は固定賃料または変動配賦の一方のみ。');
  p.notes.add('カテゴリー別は'+(exact?'従来と1〜12か月の全組み合わせを比較':'複数の初期方針から座標探索（各最大3巡）。全組み合わせの最適性は未検証')+'。評価した方針 '+scores.size+'通り。感度分析はこの方針を固定し、同条件の従来案と比較。');
  p.notes.add('同じ資金条件で残高が不足しない方針を優先し、その中で期末評価後の期待利益を比較。これは営業利益＋期末（業販手取り−帳簿原価）−期首（業販手取り−帳簿原価）で、期末現金・未入金・在庫回収価値の増分と一致。全方針で資金が不足するときは、資金手当てを前提にした参考案です。');
  if(p.gaps.size)p.notes.add('未計測の費用：'+[...p.gaps].join('・')+'。判明費用控除後の利益で参考比較し、営業利益額は未確定。');
  return {status:p.gaps.size||p.excludedQty?'provisional':'ok',notes:[...p.notes],missingCosts:[...p.gaps],excluded:p.excludedQty,
    optimizationBasis:p.gaps.size||p.excludedQty?'economicContribution':'economicProfit',limits:p.limits,baseline,scenarios,bestUniform,optimized,
    sensitivity,candidates:candidates(p,thresholds)};
}
