import {BASE_CATEGORY_CONFIG,DEFAULT_SETTINGS,categoryStorage} from './turnover-stats.js';
import {SIMULATION_DEFAULTS,estimateWholesaleReceipt} from './turnover-engine.js';

// Two disjoint, completed years. A rule is selected once, before reading the
// evaluation year's exits. Only the registered purchases are available to buy.
const DAY=86400000;
const finite=n=>Number.isFinite(n);
const amount=n=>finite(n)&&n>=0;
const iso=t=>new Date(t*DAY).toISOString().slice(0,10);
const total=(rows,fn)=>rows.reduce((s,r)=>s+fn(r),0);
function day(value) {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
  const t=Date.parse(value)/DAY;
  return finite(t)&&iso(t)===value?t:null;
}
function anniversary(t,months) {
  const d=new Date(t*DAY), target=d.getUTCMonth()+months;
  const last=new Date(Date.UTC(d.getUTCFullYear(),target+1,0)).getUTCDate();
  return Date.UTC(d.getUTCFullYear(),target,Math.min(last,d.getUTCDate()))/DAY;
}
function ageBand(listed,today) {
  if(listed===null||listed>today)return null;
  const a=new Date(listed*DAY),b=new Date(today*DAY);
  let m=12*(b.getUTCFullYear()-a.getUTCFullYear())+b.getUTCMonth()-a.getUTCMonth();
  if(anniversary(listed,m)>today)m--;
  return m>=12?12:m>=6?6:m>=4?4:m;
}
function makeLots(records,cfg) {
  const lots=[];
  for(const r of records) {
    const acquired=day(r.purchaseDate),listing=day(r.saleStartDate);
    const end=day(r.saleEndDate??r.saleDate);
    if(!['stock','sold','closed'].includes(r.status)||acquired===null || !amount(r.purchaseCost) || !Number.isSafeInteger(r.quantity) ||
       r.quantity<1 || !Object.hasOwn(BASE_CATEGORY_CONFIG,r.category)) continue;
    const storage=categoryStorage(r.category,cfg);
    const area=storage.space??(cfg.rentPerTsubo>0?storage.monthlyStorage*cfg.chairsPerTsubo/cfg.rentPerTsubo:null);
    if(!amount(area)||area===0)continue;
    lots.push({r,acquired,listing:listing!==null&&listing>=acquired?listing:null,
      end:end!==null&&end>=acquired?end:null,quantity:r.quantity,cost:r.purchaseCost*r.quantity,
      space:area*r.quantity,storage:storage.monthlyStorage*r.quantity});
  }
  // The order within a day is arbitrary but identical for every policy.
  return lots.sort((a,b)=>a.acquired-b.acquired||String(a.r.id).localeCompare(String(b.r.id)));
}
function settingsAt(lots,start,cfg,financialEvidence,manualKeys) {
  const knownOn=day(financialEvidence?.observedOn);
  const observedMonth=day((financialEvidence?.period??'')+'-01');
  const dated=knownOn??(observedMonth===null?null:anniversary(observedMonth,1));
  const keys=Object.keys(financialEvidence?.values??{}).filter(k=>!manualKeys.includes(k));
  if((dated!==null&&dated<=start)||!keys.length)
    return {settings:cfg,removed:[]};
  const settings={...cfg};
  for(const k of keys)settings[k]=null;
  // Replace withdrawn fee estimates only if observations already existed.
  const sales=lots.filter(l=>l.end!==null&&l.end<start&&l.r.status==='sold'&&l.r.channel==='retail');
  const fees=sales.filter(l=>amount(l.r.fee)&&amount(l.r.salePrice)&&l.r.salePrice>0&&l.r.fee<=l.r.salePrice);
  if(keys.includes('retailFeeRate')&&fees.length)
    settings.retailFeeRate=total(fees,l=>l.r.fee*l.quantity)/total(fees,l=>l.r.salePrice*l.quantity);
  for(const [key,field] of [['retailShipping','shipping'],['maintenancePerUnit','maintenance']]){
    const recorded=sales.filter(l=>amount(l.r[field]));
    if(keys.includes(key)&&recorded.length)settings[key]=total(recorded,l=>l.r[field]*l.quantity)/total(recorded,l=>l.quantity);
  }
  return {settings,removed:keys};
}
function buildPeriod(lots,start,end,cfg) {
  const prior=lots.filter(l=>l.end!==null&&l.end<start&&l.r.status==='sold');
  const paired=prior.filter(l=>l.r.channel==='wholesale'&&!l.r.settlementBasis&&l.cost>0&&amount(l.r.salePrice));
  const byCategory=new Map();
  for(const l of paired) {
    if(!byCategory.has(l.r.category))byCategory.set(l.r.category,[]);
    byCategory.get(l.r.category).push(l);
  }
  function recoveryStats(rows) {
    const net=rows.filter(l=>amount(l.r.fee)&&amount(l.r.shipping));
    const gross=l=>l.r.salePrice*l.quantity;
    return rows.length<5?null:{
      grossCostRatio:total(rows,gross)/total(rows,l=>l.cost),
      netSampleGrossCostRatio:net.length>=5?total(net,gross)/total(net,l=>l.cost):null,
      netCostRatio:net.length>=5?total(net,l=>gross(l)-(l.r.fee+l.r.shipping)*l.quantity)/total(net,l=>l.cost):null
    };
  }
  const recovery=new Map(),global=recoveryStats(paired);
  for(const cat of Object.keys(BASE_CATEGORY_CONFIG)){
    const local=byCategory.get(cat)||[];
    const general=recoveryStats(local)??global,byAge=new Map();
    for(const age of [0,1,2,3,4,6,12]){
      const atAge=l=>ageBand(l.listing,l.end)===age;
      byAge.set(age,recoveryStats(local.filter(atAge))??recoveryStats(paired.filter(atAge))??general);
    }
    recovery.set(cat,{general,byAge});
  }
  const before=anniversary(start,-12),recent=lots.filter(l=>l.acquired>=before&&l.acquired<start);
  const starting=lots.filter(l=>l.acquired<start&&(l.end===null||l.end>=start));
  const opportunities=lots.filter(l=>l.acquired>=start&&l.acquired<end);
  const arrivals=new Map();
  for(const lot of opportunities){
    if(!arrivals.has(lot.acquired))arrivals.set(lot.acquired,[]);
    arrivals.get(lot.acquired).push(lot);
  }
  const rent=cfg.monthlyFixedRent;
  const bought=total(recent,l=>l.quantity)/12;
  return {start,end,starting,arrivals,opportunities:opportunities.length,wholesaleRows:paired.length,recovery,
    cash:cfg.initialCash??Math.max(0,cfg.targetInventory-total(starting,l=>l.cost)),
    spaceLimit:cfg.warehouseSpaces??total(starting,l=>l.space),purchaseLimit:(cfg.monthlyPurchaseLimit??bought)*cfg.purchaseLimitMultiplier,
    prepLimit:cfg.monthlyMaintenanceLimit??bought,salesLimit:cfg.monthlySalesLimit??total(prior.filter(l=>l.end>=before),l=>l.quantity)/12,
    fixedCostsKnown:amount(cfg.monthlyOtherSga)&&(cfg.storageMode==='variable'||amount(rent))};
}
function replay(period,threshold,cfg,checkpoint) {
  checkpoint?.();
  const {start,end,arrivals}=period;
  let cash=period.cash,lowest=cash,contribution=0,overhead=0,boughtUnits=0,forcedUnits=0;
  let unknownSalesUnits=0,assumedExitUnits=0,monthBought=0,monthSold=0,variableStorage=0;
  const receivables=new Map(),held=new Map(),due=new Set(),natural=new Map(),deadlines=new Map(),expenseGaps=new Set(),paidPrep=new Map();
  let space=0,book=0;
  const addEvent=(map,t,lot)=>{if(!map.has(t))map.set(t,[]);map.get(t).push(lot);};
  function receipt(l,t) {
    const source=period.recovery.get(l.r.category);
    return estimateWholesaleReceipt(source?.byAge.get(ageBand(l.listing,t))??source?.general,l.r.purchaseCost,cfg);
  }
  function hold(l,now) {
    held.set(l.r.id,l);space+=l.space;book+=l.cost;
    if(l.end!==null && l.end<end)addEvent(natural,Math.max(now,l.end),l);
    if(threshold!==null&&l.listing!==null){
      const t=Math.max(now,anniversary(l.listing,threshold));
      if(t<end)addEvent(deadlines,t,l);
    }
  }
  for(const l of period.starting)hold(l,start);
  const terminal=t=>total([...held.values()],l=>receipt(l,t).net*l.quantity);
  const openingAdjustment=terminal(start)-book;
  const cost=(v,estimate,label)=>{
    if(amount(v))return v;
    if(amount(estimate))return estimate;
    expenseGaps.add(label);return 0;
  };
  function exit(l,now,forced) {
    if(!held.delete(l.r.id))return;
    const r=l.r,trade=forced||r.channel==='wholesale',estimate=receipt(l,now);
    let proceeds;
    if(forced || r.status==='sold'&&!amount(r.salePrice)){
      proceeds=estimate.net*l.quantity;
      if(forced){forcedUnits+=l.quantity;if(estimate.source!=='observed-net')assumedExitUnits+=l.quantity;}
      else unknownSalesUnits+=l.quantity;
    }else if(r.status==='sold'){
      const fee=trade?cfg.wholesaleFeeRate:cfg.retailFeeRate;
      const fees=cost(r.fee,amount(fee)?r.salePrice*fee:null,'販売手数料');
      const shipping=cost(r.shipping,trade?cfg.wholesaleTransport:cfg.retailShipping,'配送費');
      proceeds=(r.salePrice-fees-shipping)*l.quantity;
    }else{
      proceeds=(r.salePrice??0)*l.quantity;
    }
    if(!forced&&r.status==='sold'&&!['wholesale','retail'].includes(r.channel))unknownSalesUnits+=amount(r.salePrice)?l.quantity:0;
    // Costs already incurred on opening stock are sunk. For purchases made
    // within the window, reconcile the provisional repair cost at recorded exit.
    if(!forced&&paidPrep.has(l)&&amount(r.maintenance)){
      const adjustment=(r.maintenance-paidPrep.get(l))*l.quantity;
      cash-=adjustment;contribution-=adjustment;
    }
    space-=l.space;book-=l.cost;monthSold+=l.quantity;due.delete(l);
    contribution+=proceeds-l.cost;
    const lag=Math.ceil((trade?cfg.wholesaleSettlementDays:cfg.retailSettlementDays)??0);
    if(lag===0)cash+=proceeds;
    else receivables.set(now+lag,(receivables.get(now+lag)??0)+proceeds);
  }
  let recordedPending=[];
  for(let t=start;t<end;t++){
    checkpoint?.();
    const date=new Date(t*DAY);
    if(date.getUTCDate()===1){monthSold=0;monthBought=0;}
    cash+=receivables.get(t)??0;receivables.delete(t);
    function processExits(){
      // A recorded exit on the decision date takes priority over a hypothetical sale.
      const pending=[];
      for(const l of recordedPending.concat(natural.get(t)||[])){
        if(!held.has(l.r.id))continue;
        if(monthSold+l.quantity<=period.salesLimit)exit(l,t,false);else pending.push(l);
      }
      natural.delete(t);recordedPending=pending;
      for(const l of deadlines.get(t)||[])if(held.has(l.r.id))due.add(l);
      deadlines.delete(t);
      for(const l of due)if((l.end===null||l.end>t)&&monthSold+l.quantity<=period.salesLimit)exit(l,t,true);
    }
    processExits();
    for(const l of arrivals.get(t)||[]){
      if(monthBought+l.quantity>Math.min(period.purchaseLimit,period.prepLimit) ||
         space+l.space>period.spaceLimit+1e-8||book+l.cost>cfg.targetInventory+1e-8)continue;
      // Untimestamped maintenance on a later sale is not known at purchase.
      const prep=(cfg.maintenancePerUnit??0)*l.quantity;
      if(cash<l.cost+prep)continue;
      if(!amount(cfg.maintenancePerUnit))expenseGaps.add('仕入時の追加整備費');
      cash-=l.cost+prep;contribution-=prep;monthBought+=l.quantity;boughtUnits+=l.quantity;
      paidPrep.set(l,prep/l.quantity);
      hold(l,t);if(l.end===t)processExits();
    }
    if(cfg.storageMode==='variable'){
      const days=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
      variableStorage+=total([...held.values()],l=>l.storage)/days;
    }
    if(t+1===end || new Date((t+1)*DAY).getUTCDate()===1){
      const fixed=(cfg.monthlyOtherSga??0)+(cfg.storageMode==='variable'?0:cfg.monthlyFixedRent??0);
      overhead+=fixed;contribution-=variableStorage;cash-=fixed+variableStorage;variableStorage=0;
    }
    lowest=Math.min(lowest,cash);
  }
  const endingRecovery=terminal(end-1),valuation=endingRecovery-book-openingAdjustment;
  return {threshold,boughtUnits,forcedUnits,endingBook:book,endingRecovery,contribution,
    adjustedContribution:contribution+valuation,operatingProfit:period.fixedCostsKnown&&!expenseGaps.size?contribution-overhead:null,
    adjustedOperatingProfit:period.fixedCostsKnown&&!expenseGaps.size?contribution+valuation-overhead:null,
    fundingGap:Math.max(0,-lowest),proceedsHeld:total([...receivables.values()],x=>x),unknownSalesUnits,
    assumedExitUnits,missingCosts:[...expenseGaps],endingUnits:total([...held.values()],l=>l.quantity)};
}
function better(a,b) {
  const funded=x=>x.fundingGap<=0.01;
  if(funded(a)!==funded(b))return funded(a);
  return a.adjustedContribution>b.adjustedContribution+.01;
}
export function validateTurnoverPolicy(records,settings={},asOf,financialEvidence=null,manualKeys=[],checkpoint) {
  checkpoint?.();
  const today=day(asOf);
  if(today===null)return {status:'unavailable',reason:'分析日を確認できません。'};
  const end=day(iso(today).slice(0,7)+'-01'),cutoff=anniversary(end,-12),start=anniversary(cutoff,-12);
  const cfg={...DEFAULT_SETTINGS,...SIMULATION_DEFAULTS,...settings};
  const lots=makeLots(records,cfg);
  const early=settingsAt(lots,start,cfg,financialEvidence,manualKeys),late=settingsAt(lots,cutoff,cfg,financialEvidence,manualKeys);
  const train=buildPeriod(lots,start,cutoff,early.settings),test=buildPeriod(lots,cutoff,end,late.settings);
  const metadata={trainStart:iso(start),cutoff:iso(cutoff),end:iso(end-1),trainOpportunities:train.opportunities,
    testOpportunities:test.opportunities,trainingWholesaleRows:train.wholesaleRows,testWholesaleRows:test.wholesaleRows,
    usableRecords:lots.length,sourceRecords:records.length,
    coverage:{'原票明細':records.length,'仕入日・原価・数量・カテゴリー判明明細':lots.length,
      '期限選定年の仕入機会':train.opportunities,'翌年の仕入機会':test.opportunities,
      '選定年の開始前に確認できた業販明細':train.wholesaleRows,'翌年の開始前に確認できた業販明細':test.wholesaleRows}};
  if(!train.opportunities||!test.opportunities||!train.salesLimit||!test.salesLimit||
    !train.spaceLimit||!test.spaceLimit||!train.purchaseLimit||!test.purchaseLimit)
    return {...metadata,status:'unavailable',reason:'比較する各年度の仕入機会、倉庫・販売能力を確認できません。'};
  const baseline=replay(train,null,early.settings,checkpoint);let selected=baseline;
  for(let n=1;n<=12;n++){const trial=replay(train,n,early.settings,checkpoint);if(better(trial,selected))selected=trial;}
  const reference=replay(test,null,late.settings,checkpoint),actual=selected.threshold===null?reference:replay(test,selected.threshold,late.settings,checkpoint);
  return {...metadata,status:'ok',threshold:selected.threshold,train:{baseline,selected},test:{baseline:reference,selected:actual},
    notes:[...(early.removed.length||late.removed.length?['開始時点で未取得だった会計資料は各年度から外しました。過去の明細から補えない経費は未確認です。固定費が不明な期間は営業利益を算出せず、仕入れ余力・必要資金にも未計上の支払いが残ります。']:[]),
      '直近の完了した12か月を検証用、その前の12か月を期限選定用とします。選定年の資金不足の有無と期末回収評価後の利益から、期限なしと1〜12か月の中で期限を決め、翌年は固定します。',
      '同じ年度の2案は同じ期首在庫・資金・処理能力から開始。台帳で確認できる仕入日にだけ、まとまった数量を原価で購入し、記録上の販売終了日に売却します。同日の仕入れは登録ID順です。満庫で見送った仕入れ候補は含みません。',
      'この過去検証には実際の仕入日・販売開始日・終了日・記録済みの廃棄を使います。将来試算で仮定する仕入待ち・出品準備日数や破損率は重ねて加えません。処分時の市場価格と当時の入金日は完全には記録されていません。',
      '業販の提示額は購入・売却日と原価が判明した各年度開始前の業販から推定。資料が足りない場合は設定値で補います。差額には期首・期末在庫の回収見込額と帳簿原価の差の変化を含みます。',
      '経費・日数の入力は両案共通の試算条件です。仕入れ前の値下げ・作業履歴を再現できない明細や、購入日・原価・面積の不明な明細は結果に限界があります。実際の決算や過去の逸失利益を示すものではありません。']};
}
