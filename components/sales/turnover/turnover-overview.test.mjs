import test from 'node:test';
import assert from 'node:assert/strict';
import {renderOverview, renderStockRows} from './turnover-overview.js';
import {chart} from './turnover-charts.js';

function result(partial=false) {
  const policy=(n)=>({threshold:n,metrics:{revenue:300000+n*1000,operatingProfit:partial?null:10000+n,
    contribution:10000+n,costRate:0.4+n/1000,averageInventory:50000,turnoverMonths:3},monthly:[
    {month:1,revenue:10000,inventory:6000,cashRecovered:8000},{month:2,revenue:9000,inventory:4000,cashRecovered:7000}]});
  const scenarios=Array.from({length:12},(_,i)=>policy(i+1));
  return {status:partial?'provisional':'ok',optimizationBasis:partial?'contribution':'operatingProfit',baseline:policy(0),
    optimized:policy(15),bestUniform:scenarios.at(-1),scenarios,sensitivity:[{label:'<unsafe>',metrics:{revenue:20000,operatingProfit:null},delta:20}],
    limits:{cash:10000,book:20000},notes:['<unsafe>'],excluded:2};
}
test('overview compares every operational option and marks the profit optimal holding time on three plots',()=>{
  const html=renderOverview(result(),{months:12},'3');
  assert.ok(html.includes('value="3" selected'));assert.ok(html.includes('value="12"'));
  for (const s of ['営業利益','通常販売売上','目標とカテゴリー別案','業者間販売商品の原価','資金回収額','原価率と営業利益','3か月で業者間販売の月別推移',
    'カテゴリー別案の営業利益','営業利益が最大の共通保有期間','業販単価・販売確率・仕入能力を変えた場合']) assert.ok(html.includes(s),s);
  assert.ok(html.includes('&lt;unsafe&gt;'));assert.ok(!html.includes('<unsafe>'));
  assert.ok(!html.includes('NaN'));
});
test('partial and unavailable cases expose reason and never label partial totals as operating profit',()=>{
  const html=renderOverview(result(true),{},'baseline');assert.ok(html.includes('営業利益は未算出'));
  assert.ok(html.includes('原価率と判明費用控除後の利益'));
  assert.ok(renderOverview({status:'unavailable',notes:['<missing>']}).includes('&lt;missing&gt;'));
});
test('six-month totals, monthly targets and annualized sales and earnings use their own periods',()=>{
  const s=result(),html=renderOverview(s,{months:6,targetMonthlySales:10000000,targetAnnualSales:100000000});
  assert.ok(html.includes('6か月間の営業利益'));assert.ok(html.includes('切り替え月と営業利益（6か月計）'));
  for(const value of ['10,000,000円','100,000,000円','52,500円','630,000円','20,030円','12÷6倍']) assert.ok(html.includes(value),value);
  s.optimized.metrics.revenue=null;s.optimized.metrics.cashShortfall=5500;
  const unknown=renderOverview(s,{months:6});assert.ok(unknown.includes('月平均売上高</td><td>未算出</td><td>未算出'));
  assert.ok(unknown.includes('最大5,500円不足'));assert.ok(!unknown.includes('最大0円不足'));
  s.optimized.metrics.funding='shortfall';
  assert.ok(renderOverview(s,{months:12}).includes('資金手当て前提の参考案　年間営業利益の試算'));
});
test('scatter plots require paired values and disclose both coordinates in their data table',()=>{
  assert.ok(!chart('原価率と営業利益',['1か月'],[{name:'利益',values:[100]}],{xvalues:[null]}).includes('<svg'));
  const html=chart('原価率と営業利益',['1か月'],[{name:'利益',values:[100]}],{xvalues:[40],xlabel:'原価率',xunit:'%',unit:'万円'});
  assert.ok(html.includes('<th scope="col">原価率</th>'));assert.ok(html.includes('40%</td><td>100万円'));
  assert.ok(!html.includes('NaN'));
});
test('stock lists unit values, expected difference, availability of a decision and escapes raw item names',()=>{
  const html=renderStockRows([{name:'<test>',quantity:3,cost:1000,ageMonths:5,candidate:true,delta:20,probability:0.4,recommendedMonths:2}]);
  assert.ok(html.includes('&lt;test&gt;'));assert.ok(!html.includes('<test>'));
  for (const s of ['業者間販売候補','40%','累積配賦保管費','継続期待収益','入れ替え期待収益','1,000円']) assert.ok(html.includes(s));
});

test('owner summary compares continuing and all twelve policies with resources and terminal assets',()=>{
  const html=renderOverview(result(),{months:12});
  for (const text of ['同じ経営資源','このまま継続','期末在庫原価','期末資金','スタッフの処理能力','実際の最適月数を保証']) assert.ok(html.includes(text),text);
  assert.ok(!html.includes('カテゴリー別の推奨案'));
});

test('product decisions compare the same one and three month horizons and disclose unknown evidence',()=>{
  const html=renderStockRows([{name:'<椅子>',quantity:1,comparisons:[
    {months:1,holdExpected:100,replacementExpected:200,delta:100,holdTerminalNet:500,replacementTerminalNet:400,funding:'funded',assumptions:['<assumption>']},
    {months:3,holdExpected:null,replacementExpected:null,delta:null,funding:'unverified'}]}]);
  for(const text of ['1か月','3か月','A：通常販売で待つ','B：業者間販売して入れ替える','期末回収見込','未確認','未算出','&lt;assumption&gt;']) assert.ok(html.includes(text),text);
  assert.ok(!html.includes('<椅子>'));assert.ok(!html.includes('NaN'));
});

test('terminal-adjusted ranking distinguishes accounting P&L and leads with unavailable funding',()=>{
  const sim=result();sim.optimizationBasis='economicProfit';
  for(const s of [sim.baseline,sim.optimized,...sim.scenarios])Object.assign(s.metrics,{economicProfit:20000,economicContribution:20000,funding:'shortfall',cashShortfall:5000});
  const html=renderOverview(sim,{months:12});
  for(const text of ['この資金条件で採用できる一律の入れ替え期限は確認できません','期末価値調整後の期待利益','会計上の営業利益','月末の最大資金不足額'])assert.ok(html.includes(text),text);
  for(const s of [sim.baseline,sim.optimized,...sim.scenarios])s.metrics.funding='funded';
  assert.ok(renderOverview(sim,{months:12}).includes('一律の期限を設けず販売を続ける方が有利でした（試算）'));
});
