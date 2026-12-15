import {matchingProductProfiles} from './turnover-stats.js';

const finite=v=>typeof v==='number' && Number.isFinite(v);
const known=v=>finite(v)&&v>=0?v:null;
const first=(...xs)=>xs.find(finite)??null;
const labels={retailPrice:'通常成約単価',retailFee:'通常販売手数料',retailShipping:'通常配送費',
  monthlyStorage:'月額保有負担',monthlyMaintenance:'今後の月額追加整備費',wholesaleNet:'業販手取り'};

/** Conditional competing risks over the next month, starting at listing age.
 * No tail extrapolation and no allocation of unknown-channel sales to retail.
 * Fractional months use constant competing event intensity inside each bin.
 */
export function nextMonthRisk(group,age,minRecords=20) {
  if (!group || known(age)===null) return null;
  let t=age,remaining=1,retail=0,wholesale=0,loss=0,unknown=0,riskRecords=Infinity,riskUnits=Infinity;
  while(t<age+1-1e-8 && remaining>1e-10) {
    const bin=group.months?.[Math.floor(t+1e-8)],end=Math.min(age+1,Math.floor(t+1e-8)+1);
    if (!bin || !finite(bin.retailProbability) || !finite(bin.conditionalRetention)) return null;
    riskRecords=Math.min(riskRecords,bin.atRiskRecords??0);riskUnits=Math.min(riskUnits,bin.atRisk??0);
    const causes=[bin.retailProbability,bin.wholesaleProbability, (bin.disposalProbability??0)+(bin.giveawayProbability??0),bin.unknownProbability];
    if (!causes.every(finite)) return null;
    const total=causes.reduce((a,b)=>a+b,0),duration=end-t;
    if (total>0) {
      const exited=1-Math.pow(Math.max(0,1-total),duration),weight=remaining*exited/total;
      retail+=weight*causes[0];wholesale+=weight*causes[1];loss+=weight*causes[2];unknown+=weight*causes[3];
      remaining*=1-exited;
    }
    t=end;
  }
  return {retail,wholesale,loss,unknown,retained:remaining,atRiskRecords:riskRecords,atRiskUnits:riskUnits,
    adequate:riskRecords>=minRecords,listingAge:age};
}

function economics(row,group,settings,overrides) {
  const notes=[];
  const retailPrice=first(known(overrides.retailPrice),known(row.currentPrice),known(group?.meanRetailPrice));
  if (retailPrice!==null) notes.push(known(overrides.retailPrice)!==null?'通常成約単価：画面の仮定':known(row.currentPrice)!==null?'通常成約単価：現在の出品価格（成約保証なし）':'通常成約単価：参照区分の実売平均');
  const retailFee=first(known(overrides.retailFee),known(overrides.retailFeeRate)!==null&&retailPrice!==null?retailPrice*overrides.retailFeeRate:null,
    finite(settings.retailFeeRate)&&retailPrice!==null?retailPrice*settings.retailFeeRate:null,known(group?.meanRetailFee));
  const retailShipping=first(known(overrides.retailShipping),known(settings.retailShipping),known(group?.meanRetailShipping));
  const monthlyStorage=first(known(overrides.monthlyStorage),known(group?.monthlyStorage));
  const monthlyMaintenance=known(overrides.monthlyMaintenance);
  if(monthlyStorage!==null)notes.push('月額保有負担：'+(known(overrides.monthlyStorage)!==null?'画面の仮定':'カテゴリーの面積配賦による機会費用の仮定')+'。固定家賃が実際に減る金額ではありません。');
  const recovery=group?.channels?.wholesale;
  let wholesaleNet=finite(overrides.wholesaleNet)?overrides.wholesaleNet:null;
  if(wholesaleNet!==null) notes.push('業販手取り：画面の仮定（入力・引継ぎ値、確定見積りではありません）。将来の各期末も同額を仮定。');
  else if(settings.recoverySource!=='assumed' && finite(recovery?.netRecoveryCostRatio)&&known(row.purchaseCost)!==null && recovery.netRecoveryRecordCount>=3) {
    wholesaleNet=row.purchaseCost*recovery.netRecoveryCostRatio;
    notes.push('業販手取り：同区分の売価・原価・販売費が揃った'+recovery.netRecoveryRecordCount+'件の原価比で推定。将来も同額を仮定。');
  } else if(known(row.purchaseCost)!==null && settings.wholesaleCostRatio>0 && finite(settings.wholesaleFeeRate)&&finite(settings.wholesaleTransport)) {
    wholesaleNet=row.purchaseCost/settings.wholesaleCostRatio*(1-settings.wholesaleFeeRate)-settings.wholesaleTransport;
    notes.push('業販手取り：設定の業販原価率・費用による未検証の仮定（確定見積りではありません）。将来も同額を仮定。');
  }
  const values={retailPrice,retailFee,retailShipping,monthlyStorage,monthlyMaintenance,wholesaleNet};
  return {...values,retailNet:[retailPrice,retailFee,retailShipping].every(finite)?retailPrice-retailFee-retailShipping:null,
    missing:Object.entries(values).filter(([,v])=>!finite(v)).map(([k])=>labels[k]),notes};
}

/** A fixed retail-wait policy followed by liquidation at the SAME horizon.
 * Sale/loss hazards are conditional on remaining inventory, purchase/elapsed
 * costs are sunk. There is no new purchase, shared sales cap, or free capital
 * return. Unknown sales have zero to retail-net recovery identification bounds.
 * Cost is charged on average surviving inventory (uniform within-month exits).
 */
export function evaluateStoppingDecision(row,group,settings={},overrides={}) {
  const cost=economics(row,group,settings,overrides),age=known(row.saleAgeMonths),minRecords=Math.max(2,settings.minBandSamples??20);
  const result={id:row.id,name:row.name,brand:row.brand,category:row.category||'未分類',quantity:row.quantity,
    ageMonths:row.ageMonths,saleAgeMonths:age,cost:row.purchaseCost,currentPrice:row.currentPrice,
    cumulativeStorage:row.cumulativeStorage,groupKey:group?.key,band:group?.band??null,groupRecords:group?.recordCount??0,
    match:group?.match??null,costs:cost,path:[],action:'insufficient',candidate:false,recommendedMonths:null,
    suggestedAdditionalMonths:null,reassessInMonths:null,boundaryLimited:false,probability:null,breakEvenMonthlyBurden:null,
    lifetimeProfitNow:null,lifetimeProfitMissing:['仕入以降の実支払保管費・整備費等の累計'],notes:[...cost.notes,
      '仕入代・過去の保管費・完了済み整備費は今後の比較に再計上しません。今後の追加整備費は別入力です。',
      '販売開始からの月齢で条件付き確率を参照。仕入からの保管期間とは別です。',
      '過去の業販・廃棄も競合する終了として扱います。業販した品を小売で待ち続けた場合の確率は識別できません。',
      '廃棄・無償提供は回収0・追加処分費0の仮定です。見込む処分費は月額保有負担へ期待額を含めてください。',
      'セット商品・希少品・ブランド・状態・季節による需要差は同区分平均で再現できない場合があります。未分類セットに一律期限を付けません。',
      '比較は今から各1〜12か月。期末の未売却品は同じ業販手取りで回収。入替後の商品利益・資金利息は加算しません。']};
  if (!group || age===null) {result.reason=!group?'カテゴリー・需要区分の実績不足':'販売開始日が未確認';return result;}
  let survivor=1,retailCash=0,wholesaleCash=0,unknownCashHigh=0,exposure=0,adequate=true,knownRetailCash=0;
  for(let m=1;m<=12;m++) {
    const risk=nextMonthRisk(group,age+m-1,minRecords);
    if(!risk)break;
    if(m===1){result.probability=risk.retail;result.probabilitySupport=risk;}
    adequate&&=risk.adequate;
    const timeAtRisk=survivor*(1-(1-risk.retained)/2);
    exposure+=timeAtRisk;
    if(cost.retailNet!==null)retailCash+=survivor*risk.retail*cost.retailNet;
    if(cost.retailPrice!==null)knownRetailCash+=survivor*risk.retail*(cost.retailPrice-(cost.retailFee??0)-(cost.retailShipping??0));
    if(cost.wholesaleNet!==null)wholesaleCash+=survivor*risk.wholesale*cost.wholesaleNet;
    if(cost.retailNet!==null)unknownCashHigh+=survivor*risk.unknown*Math.max(0,cost.retailNet);
    survivor*=risk.retained;
    const priced=cost.retailNet!==null&&cost.wholesaleNet!==null;
    const preBurden=priced?retailCash+wholesaleCash+survivor*cost.wholesaleNet-cost.wholesaleNet:null;
    const complete=cost.missing.length===0;
    const burden=complete?exposure*(cost.monthlyStorage+cost.monthlyMaintenance):null;
    const waitNet=complete?cost.wholesaleNet+preBurden-burden:null;
    const delta=complete?waitNet-cost.wholesaleNet:null;
    const entry={additionalMonths:m,listingAge:age+m,risk,adequate,survivalProbability:survivor,
      expectedExposureMonths:exposure,immediateNet:cost.wholesaleNet,retailCash:priced?retailCash:null,wholesaleCash:cost.wholesaleNet!==null?wholesaleCash:null,
      terminalRecovery:cost.wholesaleNet===null?null:survivor*cost.wholesaleNet,
      futureBurden:burden,waitNet,delta,deltaUpper:delta===null?null:delta+unknownCashHigh,
      unknownExpenseBudget:cost.retailPrice!==null&&cost.wholesaleNet!==null?
        knownRetailCash+wholesaleCash+survivor*cost.wholesaleNet-cost.wholesaleNet-exposure*((cost.monthlyStorage??0)+(cost.monthlyMaintenance??0)):null,
      // This is a ceiling for combined storage + future maintenance, not a
      // profit estimate that silently puts missing expenses at zero.
      breakEvenMonthlyBurden:preBurden!==null&&exposure>0?preBurden/exposure:null};
    result.path.push(entry);
  }
  result.breakEvenMonthlyBurden=result.path[0]?.breakEvenMonthlyBurden??null;
  if(!result.path.length){result.reason='現在の販売月齢を支える観測がありません。未観測月は延長推定しません。';return result;}
  const supported=result.path.filter(p=>p.adequate&&p.delta!==null);
  if(!supported.length){result.reason=cost.missing.length?'未確認：'+cost.missing.join('・'):'同じ販売月齢の推定仕入ロットが'+minRecords+'組未満';return result;}
  const best=supported.reduce((a,b)=>b.delta>a.delta?b:a),alternative=supported.reduce((a,b)=>b.deltaUpper>a.deltaUpper?b:a),upper=alternative.deltaUpper;
  result.bestComparedAdditionalMonths=best.additionalMonths;
  result.alternativeBestAdditionalMonths=alternative.additionalMonths;
  result.supportedAdditionalMonths=supported.length;
  result.boundaryLimited=best.additionalMonths===supported.length;
  if(best.delta>0){
    result.action='wait';result.reason='入力した費用・回収額では、待つ案に正の期待差額があります。';
    result.reassessInMonths=1;
    // A maximum at the last observable month is a horizon limit, never a deadline.
    if(supported.length>=3 && !result.boundaryLimited && alternative.additionalMonths===best.additionalMonths) {
      result.suggestedAdditionalMonths=best.additionalMonths;result.recommendedMonths=age+best.additionalMonths;
    }
  } else if(upper<=0 && supported.length>=3){result.action='wholesale';result.candidate=true;result.reassessInMonths=0;result.reason='観測で支えられる今後'+supported.length+'か月の比較内では、今の業販が有利（暫定）。範囲外の需要は未確認です。';}
  else {result.action='conditional';result.reason='観測範囲または販売先不明の影響で、今業販するかは確定できません。';result.reassessInMonths=1;}
  result.notes.push('判断は入力仮定下の点推定。統計的な信頼区間ではありません。仕入日・商品名・カテゴリー・ブランドが同じ明細は1組の推定仕入ロットとして標本数を数えます。販売先不明の回収額はゼロ／小売手取りの2仮定で感度を表示し、真の金額の上下限を保証しません。');
  return result;
}

export function analyzeStoppingDecisions(history,settings={},inputs={}) {
  const groups=[...history.groups,...history.bands],byKey=new Map(groups.map(g=>[g.key,g]));
  const reviewDate=months=>{
    if(!/^\d{4}-\d{2}-\d{2}$/.test(history.asOf??''))return null;
    const d=new Date(history.asOf+'T00:00:00Z'),day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+months);
    const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(day,last));return d.toISOString().slice(0,10);
  };
  const products=[...history.stock,...history.unresolvedStock].map(row=>{
    const choices=[...matchingProductProfiles(history.productProfiles,row),byKey.get(row.groupKey),byKey.get(row.category)].filter(Boolean);
    const selected=choices.find(g=>nextMonthRisk(g,row.saleAgeMonths,Math.max(2,settings.minBandSamples??20))?.adequate)??choices[0];
    const result=evaluateStoppingDecision(row,selected,settings,
      {...inputs['*'],...inputs[row.category],...inputs[row.groupKey],...inputs[row.id]});
    result.reassessOn=result.reassessInMonths===null?null:reviewDate(result.reassessInMonths);
    result.suggestedWholesaleReviewOn=result.suggestedAdditionalMonths===null?null:reviewDate(result.suggestedAdditionalMonths);
    return result;
  });
  const categories=groups.map(g=>evaluateStoppingDecision({id:g.key,name:g.key,category:g.category,quantity:1,
    purchaseCost:g.meanCost,currentPrice:null,ageMonths:0,saleAgeMonths:0},g,settings,{...inputs['*'],...inputs[g.category],...inputs[g.key]}));
  return {products,categories,notes:['経過月ごとの生存者を分母にした小売成約確率で比較。1ロットの数量・分割IDを独立標本数とは数えません。',
    '全社の共通販売枠・仮定の銀行残高・新規仕入利益は商品期限の計算に使いません。']};
}
