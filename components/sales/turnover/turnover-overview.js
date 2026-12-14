import {chart,esc,fmt,months,pct,table,yen} from './turnover-charts.js';

const units=n=>fmt(n,'点',1);
const man=n=>Number.isFinite(n)?n/10000:null;
const percent=n=>Number.isFinite(n)?100*n:null;
const block=(title,body)=>'<section class="block"><h3>'+esc(title)+'</h3>'+body+'</section>';
const note=text=>'<p class="note">'+esc(text)+'</p>';
const notices=notes=>Array.isArray(notes)&&notes.length?'<ul>'+notes.filter(x=>typeof x==='string').map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':'';
const objective=sim=>sim.optimizationBasis==='economicProfit'?['economicProfit','期末価値調整後の期待利益']:sim.optimizationBasis==='economicContribution'?['economicContribution','期末価値調整後の判明費用控除後利益']:sim.optimizationBasis==='operatingProfit'?['operatingProfit','営業利益']:['contribution','判明費用控除後の利益'];
function diff(a,b,display) {
  if (![a,b].every(Number.isFinite)) return '未算出';
  const v=b-a;
  return (v>0?'+':'')+(display===pct?fmt(v*100,'ポイント',1):display(v));
}
const metrics=[
  ['営業利益','operatingProfit',yen],['売上高','revenue',yen],['通常販売売上','retailRevenue',yen],
  ['業者間販売売上','wholesaleRevenue',yen],['仕入額','purchases',yen],['売上原価','cogs',yen],
  ['全体原価率','costRate',pct],['粗利益','grossProfit',yen],['保管費（全社損益に計上）','storage',yen],
  ['商品別配賦保管費（参考）','allocatedStorage',yen],['販売手数料・配送費','sellingCosts',yen],['整備費','maintenance',yen],
  ['その他販管費','otherSga',yen],['判明費用控除後の利益','contribution',yen],
  ['平均在庫原価','averageInventory',yen],['在庫回転期間','turnoverMonths',months],
  ['業者間販売数量','wholesaleQty',units],['業者間販売商品の原価','wholesaleCogs',yen],['業者間販売の損益','wholesaleProfit',yen],
  ['資金回収額（販売費控除後）','cashRecovered',yen],['うち業者間販売の回収額','wholesaleCash',yen],
  ['最終月末の試算資金残高','endingCash',yen],['月末時点の最大資金不足額','cashShortfall',yen],
  ['期末在庫原価','endingInventory',yen],['期末売掛金','endingReceivables',yen],['期末在庫の回収見込（販売費控除後）','endingTerminalNet',yen]
];

function categoryLabel(sim) {
  const funding=sim.optimized?.metrics?.funding;
  if(funding==='shortfall') return 'カテゴリー別の比較参考案（資金手当て前提）';
  if(funding==='unverified') return 'カテゴリー別の比較参考案（資金の充足は未確認）';
  return 'カテゴリー別の比較参考案';
}
function scenariosList(sim) {
  return [{key:'category',label:categoryLabel(sim),scenario:sim.optimized},
    {key:'baseline',label:'従来運用',scenario:sim.baseline},
    ...sim.scenarios.map(s=>({key:String(s.threshold),label:s.threshold+'か月で業者間販売',scenario:s}))];
}
function comparison(sim,selected,period) {
  const a=sim.baseline.metrics,b=selected.scenario.metrics;
  const options=scenariosList(sim).map(s=>'<option value="'+esc(s.key)+'"'+(s.key===selected.key?' selected':'')+'>'+esc(s.label)+'</option>').join('');
  return block(period+'か月間の経営成績','<label class="inline">比較する運用　<select id="scenario-select">'+options+'</select></label>'+
    table(['指標','従来運用',selected.label,'従来運用との差'],metrics.map(([name,key,display])=>[name,display(a[key]),display(b[key]),diff(a[key],b[key],display)]))+
    note('数量は期待値です。商品別の配賦保管費は倉庫の使用状況を評価するための参考値です。'));
}
function chartGroup(sim,selected,adequate,knowsProfit,period) {
  const all=sim.scenarios,[key,label]=objective(sim), labels=all.map(s=>s.threshold+'か月');
  const index=adequate?all.findIndex(s=>s.threshold===sim.bestUniform?.threshold):-1;
  const funding=sim.bestUniform?.metrics.funding;
  const highlightLabel=(funding==='funded'?'設定した資金条件内で':funding==='shortfall'?'資金手当て前提で':'')+label+'が最大の共通保有期間';
  const moneySeries=(name,values)=>({name,values:values.map(man)});
  const baseline=sim.baseline.metrics,opt=sim.optimized.metrics;
  const two=[baseline[key],opt[key]];
  const best=two.every(Number.isFinite)?(two[1]>two[0]?1:two[0]>two[1]?0:-1):-1;
  const duration=period===12?'（年間）':'（'+period+'か月計）';
  const showAccounting=knowsProfit&&key!=='operatingProfit';
  const returns=[moneySeries(label,all.map(s=>s.metrics[key]))];
  if(showAccounting)returns.push(moneySeries('会計上の営業利益',all.map(s=>s.metrics.operatingProfit)));
  const comparisonSeries=[moneySeries(label,two)];
  if(showAccounting)comparisonSeries.push(moneySeries('会計上の営業利益',[baseline.operatingProfit,opt.operatingProfit]));
  const choices=[
    chart('切り替え月と'+label+duration,labels,returns,{unit:'万円',highlight:index,highlightLabel}),
    chart('切り替え月と売上高'+duration,labels,[moneySeries('売上高',all.map(s=>s.metrics.revenue))],{unit:'万円',highlight:index,highlightLabel}),
    chart('原価率と'+label+duration,labels,returns,
      {unit:'万円',xvalues:all.map(s=>percent(s.metrics.costRate)),xunit:'%',xlabel:'原価率',highlight:index,highlightLabel}),
    chart('従来運用とカテゴリー別案の'+label+duration,['従来運用','カテゴリー別案'],comparisonSeries,
      {unit:'万円',bars:true,highlight:best,highlightLabel:label+'が大きい運用'})
  ];
  const monthly=selected.scenario.monthly||[];
  const partialCash=monthly.some(r=>r.cashRecovered===null && Number.isFinite(r.knownCashRecovered));
  const cashSeries=partialCash?['回収見込（判明した販売費のみ控除）','knownCashRecovered']:['販売費控除後の資金回収額','cashRecovered'];
  return '<div class="charts">'+choices.join('')+'</div>'+
    chart(selected.label+'の月別推移',monthly.map(r=>r.month+'月目'),
      [['売上高','revenue'],['月末在庫原価','inventory'],cashSeries]
        .map(([name,k])=>moneySeries(name,monthly.map(r=>r[k]))),{unit:'万円'});
}
function sensitivity(sim) {
  return block('業販単価・販売確率・仕入能力を変えた場合',
    note('カテゴリー別の方針を固定し、同じ条件の従来運用と比較します。業販原価率100%では、手数料と搬送費を引く前の業販売価で仕入原価を回収します。')+
    table(['条件','業販原価率','新規販売確率倍率','仕入能力倍率','売上高','営業利益','従来の営業利益','営業利益の差','期末の回収価値を反映した差（判明分）'],
      sim.sensitivity.map(s=>[s.label,pct(s.wholesaleCostRatio),fmt(s.newSaleMultiplier,'倍',2),fmt(s.purchaseLimitMultiplier,'倍',2),
        yen(s.metrics.revenue),yen(s.metrics.operatingProfit),yen(s.baselineProfit),yen(s.accountingDelta),yen(s.delta)])));
}
function constraints(sim,settings) {
  const limits=sim.limits||{};
  return block('計算に使った経営資源と条件',
    table(['開始時の仕入余力','目標在庫原価','倉庫容量','月間仕入上限','月間整備上限','月間販売上限','月間固定賃料'],
      [[yen(limits.cash),yen(limits.book),fmt(limits.warehouse,'脚換算',1),units(limits.purchases),units(limits.maintenance),
        units(limits.sales),settings.storageMode==='variable'?'変動費方式':yen(limits.rent)]])+
    '<details><summary>配賦、制約と探索方法の詳細</summary>'+notices(sim.notes)+'</details>');
}
function policySummary(sim) {
  const [key,label]=objective(sim);
  const choices=[{label:'このまま継続',scenario:sim.baseline},...sim.scenarios.map(s=>({label:s.threshold+'か月で業者間販売',scenario:s}))];
  return block('同じ経営資源で、このまま続けるか・入れ替えるか',
    note('以下は過去の実績から作った将来の試算です。開始時の資金・在庫・倉庫・スタッフの処理能力と比較期間をそろえて、方針だけを変えています。')+
    table(['運用方針',label,'継続との差','会計上の営業利益','売上高','期末在庫原価','期末在庫の回収見込','期末売掛金','期末資金','資金の確認'],choices.map(({label:choice,scenario})=>{
      const m=scenario.metrics;
      return [choice,yen(m[key]),diff(sim.baseline.metrics[key],m[key],yen),yen(m.operatingProfit),yen(m.revenue),yen(m.endingInventory??scenario.monthly?.at(-1)?.inventory),yen(m.endingTerminalNet),yen(m.endingReceivables),yen(m.endingCash),
        m.funding==='funded'?'設定条件内':m.funding==='shortfall'?'追加資金が必要':'未確認'];
    }))+note('在庫を多く残す方針と売り切る方針では、期末資産も違います。営業利益・現金・残った在庫を一緒に確認してください。期末在庫原価は売却して回収できる金額ではありません。'));
}
export function renderOverview(sim,settings={},selection='category') {
  if (!sim?.baseline || !sim.optimized) return block('シミュレーションの算出条件',
    notices(sim?.notes)||note('仕入・販売履歴と、営業に使える資金・倉庫・処理能力を確認してください。'));
  const period=settings.months??12, choices=scenariosList(sim),selected=choices.find(s=>s.key===String(selection))||choices[0];
  const knowsProfit=Number.isFinite(sim.optimized.metrics.operatingProfit);
  const [key,label]=objective(sim);
  const best=sim.bestUniform,adequate=Number.isFinite(best?.metrics?.[key]),opt=sim.optimized.metrics;
  const optValue=opt[key],base=sim.baseline.metrics[key];
  const fundingCaveat=opt.funding==='shortfall'?'資金手当て前提の参考案　':opt.funding==='unverified'?'資金充足未確認の参考案　':'';
  const noFunded=[sim.baseline,...sim.scenarios].every(s=>s.metrics.funding==='shortfall');
  const baselineWins=sim.baseline.metrics.funding===best?.metrics?.funding&&Number.isFinite(base)&&base>=best?.metrics?.[key];
  const title=noFunded?'この資金条件で採用できる一律の入れ替え期限は確認できません':baselineWins?'一律の期限を設けず販売を続ける方が有利でした（試算）':fundingCaveat+(period===12?'年間':period+'か月間の')+label+'の試算　'+yen(optValue);
  let lead='<section class="block lead"><h2>'+esc(title)+'</h2>'+note(categoryLabel(sim)+'。従来運用との差 '+diff(base,optValue,yen)+'。');
  if(noFunded)lead+=note('追加資金を仮定したカテゴリー別案の会計上の営業利益：'+yen(opt.operatingProfit)+'。月末の最大資金不足額：'+yen(opt.cashShortfall)+'。');
  if(sim.optimizationBasis?.startsWith('economic'))lead+=note('方針の順位は、会計上の営業利益に期首・期末の在庫原価と回収見込の差を反映した金額で比較します。資金を同じ期末まで使った場合の経済的な増減です。会計上の営業利益は別列に表示します。');
  if (opt.funding==='shortfall') lead+=note('検討した範囲では、現在の資金条件で全期間の支払いをまかなえる運用は見つかりませんでした。');
  if (opt.funding==='funded') lead+=note('設定・推定した開始資金、倉庫容量、月間処理能力の範囲で、月末資金が不足しない案を優先しました。実績の再現性や、月内の入出金・人員配置は別途確認が必要です。');
  if (adequate) {
    const scope=best.metrics.funding==='funded'?'設定資金内の案で':best.metrics.funding==='shortfall'?'資金手当てを前提に':'';
    lead+=note('今回の仮定で全カテゴリーに共通の保有期間を1〜12か月で比べると、'+scope+best.threshold+'か月で'+label+'が最大です。実際の最適月数を保証するものではありません。');
  }
  if (!knowsProfit) lead+='<p class="notice">未確認の費用があるため、営業利益は未算出です。表示している暫定案は判明費用控除後の利益で比較しています。</p>';
  if(sim.optimizationBasis==='economicContribution')lead+=note('費用または期末在庫の回収価値に未確認項目があり、期末価値調整後の利益は判明分による暫定比較です。');
  if (sim.missingCosts?.length) lead+=note('未確認の費用は'+sim.missingCosts.join('・')+'です。');
  if (sim.excluded>0) lead+=note('保有期間や原価などの条件が揃わず、販売予測から外れた在庫は'+units(sim.excluded)+'です。');
  if (opt.cashShortfall>0) lead+='<p class="notice">'+esc('設定した開始資金・費用では、カテゴリー別案の月末資金が最大'+yen(opt.cashShortfall)+'不足します。この条件で運用するには追加の資金手当てが必要です。')+'</p>';
  lead+='</section>';
  const monthly=v=>Number.isFinite(v) && period>0?v/period:null;
  const annual=v=>Number.isFinite(v) && period>0?v*12/period:null;
  const targetRows=[
    ['月平均売上高',yen(settings.targetMonthlySales),yen(monthly(opt.revenue))],
    [period===12?'年商':'年換算売上高',yen(settings.targetAnnualSales),yen(annual(opt.revenue))],
    ['平均在庫原価',yen(settings.targetInventory),yen(opt.averageInventory)],
    ['在庫回転期間',months(settings.targetTurnMonths),months(opt.turnoverMonths)]];
  const annualRunRate=period===12?'':block('年換算での運用比較',
    note('各運用の'+period+'か月分の売上・利益を12÷'+period+'倍した参考額です。季節性や期首在庫の消化時期によって、実際の12か月の結果は変わります。')+
    table(['年換算の指標','従来運用',selected.label,'差額'],[['売上高','revenue'],['営業利益','operatingProfit'],['判明費用控除後の利益','contribution']].map(([name,k])=>{
      const a=annual(sim.baseline.metrics[k]),b=annual(selected.scenario.metrics[k]);
      return [name,yen(a),yen(b),diff(a,b,yen)];
    })));
  return lead+policySummary(sim)+comparison(sim,selected,period)+annualRunRate+chartGroup(sim,selected,adequate,knowsProfit,period)+
    sensitivity(sim)+block('目標とカテゴリー別案',table(['指標','目標','試算'],targetRows))+constraints(sim,settings);
}

export function renderStockRows(rows) {
  if (!Array.isArray(rows) || !rows.length) return note('この条件に一致する現在庫はありません。');
  return note('数量以外の金額は1点あたりです。Aはこの商品を通常販売で待つ、Bは今業者間で売って入れ替える場合です。同じ1か月後・3か月後の時点で比べ、残った在庫の回収見込も含めます。支払い済みの費用は再計上しません。')+
    table(['商品','ブランド','カテゴリー','数量','仕入原価','現在の販売価格','試算の通常成約単価','仕入からの保管期間','販売開始からの期間','比較案の販売期間','累積配賦保管費',
      '翌月通常販売確率','継続期待収益（1か月）','入れ替え期待収益（1か月）','期待収益差（B−A）','判断'],
      rows.map(r=>[r.name,r.brand||'未記録',r.category,units(r.quantity),yen(r.cost),yen(r.currentPrice),yen(r.expectedSalePrice),months(r.ageMonths),months(r.saleAgeMonths),
        r.recommendedMonths!=null?months(r.recommendedMonths):'月数指定なし',yen(r.cumulativeStorage),pct(r.probability),
        yen(r.holdExpected),yen(r.replacementExpected),yen(r.delta),r.candidate?'業者間販売候補':r.overdue?'比較案の期間に到達':
          !Number.isFinite(r.delta)||r.comparisons?.find(c=>c.months===1)?.conditional?'条件付き・判断材料不足':'継続候補（試算）']),{classes:['name']})+
    rows.map(r=>{
      const comparisons=Array.isArray(r.comparisons)?r.comparisons:[];
      return '<details class="product-comparison"><summary>'+esc(r.name)+'：1か月・3か月のA/B比較と根拠</summary>'+
        (comparisons.length?table(['同じ比較期間','A：通常販売で待つ','B：業者間販売して入れ替える','差（B−A）','A：期末回収見込','B：期末回収見込','追加で仕入れる数量','資金の確認'],comparisons.map(c=>[
          months(c.months),yen(c.holdExpected),yen(c.replacementExpected),yen(c.delta),yen(c.holdTerminalNet),yen(c.replacementTerminalNet),units(c.incrementalPurchasedQty),
          c.funding==='funded'?'設定条件内':c.funding==='shortfall'?'追加資金が必要':'未確認'])):note('同じ期間でのA/B比較は未算出です。'))+
        note('金額は開始時点の商品の回収見込を共通の基準にした増減です。将来の販売確率・仕入れ機会・再販売単価には推定が含まれます。期末の在庫価値は現金の入金とは区別してください。')+
        note('確からしさ：商品単体の再現性や差額の信頼区間は未確認です。標本不足・費用欠損・仕入れ不能によって判断は変わります。未算出を利益ゼロとは扱いません。')+
        note('翌月販売確率の参照標本：'+units(r.probabilitySupport?.atRisk)+'。'+(r.probabilitySupport?.basis==='observed-age-bin'?'同じ販売経過月の実績を参照します。':'実績の尾部をまとめた推定です。'))+
        comparisons.map(c=>notices(c.assumptions)).join('')+'</details>';
    }).join('');
}
