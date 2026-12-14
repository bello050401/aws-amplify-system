import {chart, esc, fmt, months, pct, table, yen} from './turnover-charts.js';

const units = n => fmt(n,'点');
const records = n => fmt(n,'件');
const percentagePoints = value => Number.isFinite(value) ? value*100 : null;
const section = (heading, content) => '<section class="block"><h3>'+esc(heading)+'</h3>'+content+'</section>';
const note = text => '<p class="note">'+esc(text)+'</p>';
const detail = (heading, body) => '<details><summary>'+esc(heading)+'</summary>'+body+'</details>';
const channelNames = {retail:'通常販売',wholesale:'業者間販売',unknown:'チャネル不明'};
const fieldLabels = {purchaseDate:'仕入日',saleStartDate:'販売開始日',saleEndDate:'販売終了日',purchaseCost:'仕入原価',saleDate:'販売日（互換項目）',salePrice:'実売価格',
  fee:'販売手数料',shipping:'販売時の会社負担配送費',maintenance:'メンテナンス費',currentPrice:'現在の販売価格',
  quantity:'数量',brand:'ブランド',channel:'販売チャネル'};
const excludeLabels={rugs:'ラグ・カーペット',unclassified:'カテゴリー未分類',unknownStatus:'在庫状況不明',
  missingQuantity:'数量不明',futurePurchase:'基準日後の仕入れ',invalidDates:'販売日が仕入日より前（日数の集計外）'};

function financialTable(groups, byBand=false) {
  if (!groups.length) return note('この区分で表示できる実績はありません。');
  return table([byBand?'価格帯':'カテゴリー','明細数','平均仕入原価','平均実売価格','平均粗利益','原価率',
    '月額保管費／点','累積配賦保管費','実質商品利益計','利益算出対象','年間資金収益率','月間スペース収益／椅子1脚分',
    '年間スペース収益／椅子1脚分'],
    groups.map(g=>[byBand?g.band:g.category,records(g.recordCount),yen(g.meanCost),yen(g.meanSalePrice),
      yen(g.meanGrossProfit),pct(g.costRatio),yen(g.monthlyStorage),yen(g.cumulativeStorage),yen(g.totalNetProfit),
      units(g.coverage.netProfit)+' / '+units(g.purchasedUnits),pct(g.capitalAnnualReturn),yen(g.spaceMonthlyReturn),yen(g.spaceAnnualReturn)]));
}

function channels(groups) {
  const sums = {};
  for (const key of Object.keys(channelNames)) {
    const values=groups.map(g=>g.channels?.[key]).filter(Boolean);
    const sum = field => {
      const known=values.map(x=>x[field]).filter(Number.isFinite);
      return known.length?known.reduce((a,b)=>a+b,0):null;
    };
    const c=Object.fromEntries(['units','priceKnownUnits','pairedUnits','revenue','matchedRevenue','cost','grossProfit','netProfit','netKnownUnits'].map(field=>[field,sum(field)]));
    if (c.units>0 && !c.priceKnownUnits) c.revenue=null;
    if (c.units>0 && !c.pairedUnits) {c.matchedRevenue=null;c.cost=null;c.grossProfit=null;}
    if (c.units>0 && !c.netKnownUnits) c.netProfit=null;
    sums[key]=c;
  }
  return sums;
}

function channelTable(groups) {
  const all=channels(groups);
  return table(['成約チャネル','販売数量','実売価格がある数量','実売額計','原価と突合済みの売上','対応する売上原価','粗利益計','実質利益計','実質利益算出対象'],
    Object.entries(channelNames).map(([key,label])=>{
      const c=all[key];
      return [label,units(c.units),units(c.priceKnownUnits),yen(c.revenue),yen(c.matchedRevenue),yen(c.cost),yen(c.grossProfit),
        yen(c.netProfit),units(c.netKnownUnits)];
    }));
}

function recommendation(sim,category) {
  const byCategory=sim?.optimized?.thresholds;
  if (!byCategory || !Object.hasOwn(byCategory,category) || sim.status==='unavailable') return '未算出';
  const threshold=byCategory[category];
  const choice=threshold===null?'従来運用':Number.isInteger(threshold)&&threshold>=1?months(threshold):'未算出';
  if(choice==='未算出') return choice;
  const qualifiers=[];
  if(sim.optimized?.metrics?.funding==='shortfall') qualifiers.push('資金手当て前提');
  if(sim.optimized?.metrics?.funding==='unverified') qualifiers.push('資金充足未確認');
  if(sim.optimizationBasis==='contribution') qualifiers.push('暫定');
  return qualifiers.length?choice+'（'+qualifiers.join('・')+'）':choice;
}

export function renderHistory(history,simulation,selectedCategory) {
  const allGroups=history?.groups || [];
  const groups=selectedCategory?allGroups.filter(g=>g.category===selectedCategory):allGroups;
  if (!groups.length) return section('カテゴリー実績',note('基準日までにカテゴリーと数量を特定できた実績がありません。'));
  const selected=groups.find(g=>g.category===selectedCategory)||groups[0];
  const name=selected.category, monthLabels=selected.months.map(x=>x.month+'か月');
  const bands=history.bands.filter(g=>g.category===name),saleBands=history.salePriceBands.filter(g=>g.category===name);
  const probability=chart(name+'の販売確率と滞留率',monthLabels,[
    {name:'月初在庫の通常販売確率',values:selected.months.map(x=>percentagePoints(x.retailProbability))},
    {name:'月初在庫の業者間販売確率',values:selected.months.map(x=>percentagePoints(x.wholesaleProbability))},
    {name:'販売開始時からの滞留率',values:selected.months.map(x=>percentagePoints(x.retainedProbability))}
  ],{unit:'%'});
  const netMeasured=groups.some(g=>Number.isFinite(g.spaceAnnualReturn));
  const productivity=chart(netMeasured?'カテゴリー別の年間スペース収益':'カテゴリー別の年間スペース収益（販売費・整備費控除前）',
    groups.map(g=>g.category),[{name:netMeasured?'椅子1脚分あたりの年間実質収益':'椅子1脚分あたりの保管費控除後粗利益',
      values:groups.map(g=>netMeasured?g.spaceAnnualReturn:g.spaceAnnualBeforeSellingCosts)}],{unit:'円',bars:true})+
    (netMeasured?'':note('商品別の販売・整備費が不足しているため、この図は粗利益から配賦保管費を引いた段階の金額です。'));
  const thresholdHeader=simulation?.optimized?.metrics?.funding==='shortfall'?'比較案の期間（資金手当て前提）':'比較案の販売期間';
  const timing=table(['カテゴリー',thresholdHeader,'在庫','通常販売済','業者販売済','販売先不明','確認できた保有期間',
    '販売済の平均販売期間','全在庫の販売期間中央値','12か月までの制限平均販売期間'],
    groups.map(g=>[g.category,recommendation(simulation,g.category),units(g.stockUnits),units(g.retailSoldUnits),units(g.wholesaleSoldUnits),
      units(g.unknownSoldUnits),units(g.coverage.survivalUnits),months(g.meanSoldMonths),months(g.medianMonths),months(g.restrictedMeanMonths)]));
  const monthly=table(['保有月','月初の対象','通常販売','業者間販売','チャネル不明販売','観察終了・未販売','通常販売確率','滞留率'],
    selected.months.map(m=>[months(m.month),units(m.atRisk),units(m.retail),units(m.wholesale),units(m.unknown),units(m.censored),pct(m.retailProbability),pct(m.retainedProbability)]));
  const bandCohorts=bands.length
    ? financialTable(bands,true)+table(['取得時の価格帯','在庫','通常販売済','中央値','保有1か月目の通常販売確率'],
      bands.map(g=>[g.band,units(g.stockUnits),units(g.retailSoldUnits),months(g.medianMonths),pct(g.months[0].retailProbability)]))
    : note('このカテゴリーの価格帯は標本が足りないため、予測にはカテゴリー全体の実績を使います。');
  const realized=saleBands.length?financialTable(saleBands,true):note('実売金額の標本数が基準に達した価格帯はありません。');
  return renderMonthlySaleDurations(history,selectedCategory)+'<div class="charts">'+probability+productivity+'</div>'+
    section('仕入れから販売開始までの準備期間',table(['カテゴリー','日付確認済み数量','明細数','平均準備日数','準備日数の中央値'],groups.map(g=>[
      g.category,units(g.prepDelay?.units),records(g.prepDelay?.recordCount),fmt(g.prepDelay?.meanDays,'日',1),fmt(g.prepDelay?.medianDays,'日',1)]))+
      note('仕入日から登録された販売開始日までの実績です。販売を待った日数や保管費の日数と区別します。'))+
    section('保有期間と販売数量',timing+note('中央値は未販売在庫も含めた推定値です。観測期間内に半数が退出していない区分は未算出です。')+
      (simulation?.optimizationBasis==='contribution'?note('暫定の月数は、確認・設定できた費用を控除した貢献利益による試算です。営業利益での判定に必要な費用は設定画面で確認できます。'):''))+
    section('カテゴリー別の収益',financialTable(groups)+note('原価率は仕入原価と実売価格の両方がある商品の金額合計から計算します。実質利益は費用が確認できた商品の合計です。算出対象の点数も併せて確認できます。'))+
    section('販売チャネル別の実績',channelTable(groups))+
    section('販売開始後の月数と、実際の業者間販売の回収率',
      table(['カテゴリー','販売開始後の期間','業者間販売数量','控除前：算出数量','控除前：算出明細数','控除後：算出数量','控除後：算出明細数','販売費控除前の原価回収率','手数料・配送費控除後の原価回収率'],(selectedCategory?groups:[{category:'全カテゴリー',wholesaleBySaleAge:history.wholesaleBySaleAge}]).flatMap(g=>(g.wholesaleBySaleAge||[]).map(a=>[
        g.category,months(a.fromMonths)+'〜'+(a.toMonths==null?'以降':months(a.toMonths)),units(a.units),units(a.recoveryGrossUnits),records(a.recoveryGrossRecordCount),units(a.netRecoveryUnits),records(a.netRecoveryRecordCount),pct(a.grossRecoveryCostRatio),pct(a.netRecoveryCostRatio)])))+
      note('実際に業者間で売れた商品の実績です。費用が確認できる商品の回収額合計÷対応する仕入原価合計で計算します。売れ残りを任意の月数で売ると同じ回収率になる保証はありません。'))+
    section(name+'の価格帯',note('予測は仕入時点で判定できる価格帯から計算します。初回の販売予定価格がない場合は仕入原価を通常販売の基準原価率で割って分類します。')+
      bandCohorts+detail('成約時の実売価格帯別の収益',realized+note('成約した商品の金額で分けた集計です。未販売在庫の販売確率を推定するときは取得時の区分を使います。'))) +
    section(name+'の月別内訳',monthly+
      note('販売確率の分母は販売開始後のその月の開始時に残っていた数量です。滞留率は販売開始時点の在庫が各月末にも残る割合です。観察が途中で終わり、その月末まで追えない場合は未算出です。')+
      (selected.tail?note('12か月を超えた在庫は'+records(selected.tail.recordCount)+'、延べ'+fmt(selected.tail.exposureUnitMonths,'点・月',1)+
        'を観測しました。この区間の翌月通常販売確率は'+pct(selected.tail.retailProbability)+'です。'):''));
}

export function renderMonthlySaleDurations(history,category='') {
  const rows=(history?.monthlySaleDurations||[]).flatMap(m=>{
    const value=category?m.categories?.[category]:m;
    return value?[{month:m.month,...value}]:[];
  });
  const summary=rows.map(m=>[m.month,records(m.recordCount),units(m.units),units(m.datedUnits),fmt(m.meanDays,'日',1),fmt(m.medianDays,'日',1),units(m.missingStartUnits),units(m.invalidDateUnits)]);
  return section('月別の販売期間（販売終了月で集計）',
    note('実績です。登録された販売開始日から販売終了日までの日数を、販売終了月ごとに集計します。仕入日からの日数とは別です。平均・中央値は数量で加重し、開始日欠損・不正日付は日数集計から除きます。'+(category?'対象：'+category+'。':'対象：全カテゴリー。'))+
    (rows.length?table(['販売終了月','成約明細数','成約数量','日数算出数量','平均販売日数','販売日数の中央値','開始日欠損の数量','日付不整合の数量'],summary):note('販売終了月とカテゴリーを確認できる成約実績がありません。'))+
    detail('販売チャネル別の販売期間',table(['販売終了月','チャネル','成約数量','日数算出数量','平均販売日数','販売日数の中央値','開始日欠損の数量','日付不整合の数量'],
      rows.flatMap(m=>Object.entries(channelNames).map(([key,label])=>{const c=m.channels?.[key]||{};return [m.month,label,units(c.units),units(c.datedUnits),fmt(c.meanDays,'日',1),fmt(c.medianDays,'日',1),units(c.missingStartUnits),units(c.invalidDateUnits)];}))))+
    note('販売終了日がない成約は月別に振り分けられません。全カテゴリーで終了日不明の成約は'+units(history?.monthlySaleDurationExclusions?.missingEndUnits)+'／'+records(history?.monthlySaleDurationExclusions?.missingEndRecords)+'です。販売前の整備期間と廃棄の退出日はこの販売期間に混ぜません。'));
}

function auditFields(history,dataset) {
  // The raw snapshot is used for completeness, including records omitted from statistical groups.
  const rows=dataset?.records;
  if (!Array.isArray(rows)) return table(['分析対象の項目','欠損数量'],
    Object.entries(fieldLabels).map(([k,label])=>[label,units(history.missing[k])]));
  const entries={name:'商品名',category:'分類できたカテゴリー',...fieldLabels,status:'在庫・成約状況'};
  return table(['元データの項目','対象明細数','値がある明細','未記録・不明の明細'],
    Object.entries(entries).map(([field,label])=>{
      const target=rows.filter(row=>
        (!['saleDate','salePrice','fee','shipping','channel'].includes(field)||row.status==='sold') &&
        (field!=='saleEndDate'||row.status==='sold'||row.status==='closed') &&
        (field!=='currentPrice'||row.status==='stock'));
      const n=target.filter(r=>r[field]!==null && r[field]!==undefined && r[field]!=='' && r[field]!=='unknown' && r[field]!=='未分類').length;
      return [label,records(target.length),records(n),records(target.length-n)];
    }));
}

function validationScore(verification) {
  if (!verification) return note('販売確率を検証できる履歴が不足しています。');
  const v=verification;
  return note(v.cutoff+'時点で未販売の在庫を対象に、'+v.end+'までの'+v.holdoutMonths+'か月間に通常販売できた数量を照合しました。')+
    table(['検証前の学習対象','開始時の対象','評価できた数量','評価範囲外','通常販売予測','通常販売実績',
      '予測確率平均','実績割合','Brierスコア'],
      [[units(v.trainingUnits),units(v.eligibleUnits),units(v.testUnits),units(v.skippedUnits),
        fmt(v.predictedRetailUnits,'点',1),units(v.actualRetailUnits),pct(v.meanPredictedProbability),pct(v.actualRate),fmt(v.brierScore,'',4)]])+
    (v.reason?note(v.reason):'')+
    (v.monetary?table(['検証期間の通常販売','金額照合対象','予測額','実績額','差額（予測−実績）'],
      Object.entries({retailRevenue:'通常販売売上',grossProfit:'通常販売粗利益',contribution:'販売・整備費控除後（保管費前）'}).map(([key,label])=>{
        const m=v.monetary[key]||{};
        return [label,units(m.units),yen(m.predicted),yen(m.actual),yen(m.error)];
      }))+note('検証前の同区分の通常成約単価・費用と、検証開始時に分かる商品別原価を使います。金額の根拠が不足する行は該当項目の予測・実績からともに外します。'):'')+
    note('Brierスコアは販売確率と実績（通常販売1、それ以外0）の二乗誤差を数量で加重した値です。0に近いほど誤差が小さくなります。業者への切り替えで増える営業利益は試算で、実現した利益との差の検証は別途必要です。');
}

function policyBacktest(v) {
  if (!v) return note('前年に選んだ期限を翌年の記録で確認する検証は未実施です。');
  if (!v.test) return note(v.reason||'独立した翌年の検証に必要な仕入・成約記録が不足しています。');
  const a=v.test.baseline||{},b=v.test.selected||{};
  const key=Number.isFinite(a.operatingProfit)&&Number.isFinite(b.operatingProfit)?'operatingProfit':'contribution';
  const delta=Number.isFinite(a[key])&&Number.isFinite(b[key])?b[key]-a[key]:null;
  const missing=[...new Set([...(v.missingCosts||[]),...(a.missingCosts||[]),...(b.missingCosts||[]),...(v.train?.baseline?.missingCosts||[]),...(v.train?.selected?.missingCosts||[])])];
  return note('前年に選んだ期限を翌年の仕入・成約記録で検証します。学習期間 '+(v.trainStart||'未確認')+'〜'+(v.cutoff||'未確認')+'、翌年の評価終了 '+(v.end||'未確認')+'。選んだ期限：'+(v.threshold==null?'強制販売なし':v.threshold+'か月')+'。')+
    note('翌年の'+(key==='operatingProfit'?'営業利益':'判明費用控除後の利益')+'の差（選択案−継続）：'+yen(delta)+'。')+
    table(['翌年の指標','このまま継続','前年に選んだ期限'],[
      ['営業利益',yen(a.operatingProfit),yen(b.operatingProfit)],['判明費用控除後の利益',yen(a.contribution),yen(b.contribution)],
      ['期末在庫原価',yen(a.endingBook),yen(b.endingBook)],['期末の回収見込',yen(a.endingRecovery),yen(b.endingRecovery)],
      ['期末価値調整後の営業利益',yen(a.adjustedOperatingProfit),yen(b.adjustedOperatingProfit)],
      ['期末価値調整後の判明費用控除後利益',yen(a.adjustedContribution),yen(b.adjustedContribution)],
      ['追加資金の必要額',yen(a.fundingGap),yen(b.fundingGap)],['仕入数量',units(a.boughtUnits),units(b.boughtUnits)],
      ['期限による業者間販売数量',units(a.forcedUnits),units(b.forcedUnits)],['成約経路不明の数量',units(a.unknownSalesUnits),units(b.unknownSalesUnits)],
      ['仮定した退出数量',units(a.assumedExitUnits),units(b.assumedExitUnits)]])+
    note('学習時の仕入機会 '+records(v.trainOpportunities)+'、翌年の仕入機会 '+records(v.testOpportunities)+'。実際に違う方針を実行した結果ではなく、記録上の機会を使った再試算です。売却後の再仕入れや未知の成約は仮定の影響を受けます。')+
    note('固定費の扱い：'+(v.fixedOverheadNote||v.overheadNote||'学習・評価期間に確認できた費用だけで比較します。推定した固定費や未確認の固定費は、実際の営業利益との誤差になり得ます。'))+
    (missing.length?note('未確認の費用（学習・評価の合計）：'+missing.join('・')):'')+
    (v.coverage?detail('検証に使用した元データの範囲',table(['項目','値'],Object.entries(v.coverage).filter(([,value])=>['number','string'].includes(typeof value)).map(([name,value])=>[name,value]))):'')+
    (v.status!=='ok'?note('検証の状態：'+({partial:'一部条件が未確認',incomplete:'未確認条件あり',unavailable:'算出不可'}[v.status]||'条件の確認が必要')+'。'+(v.reason||'条件と不足データを確認してください。')):'')+
    (Array.isArray(v.notes)?'<ul>'+v.notes.map(n=>'<li>'+esc(n)+'</li>').join('')+'</ul>':'');
}
function markdownEvidence(v) {
  if (!v) return '';
  return section('値下げ記録と、その後1か月の成約実績',
    note(v.note||'紐付けできた出品のうち、同じ1か月間を追跡できる記録を比較しています。')+
    note('紐付け商品 '+records(v.linkedItems)+'、値下げイベント '+records(v.events)+'。値下げの有無は無作為に決まっていないため、成約率の差を値下げの効果とは断定できません。記録なしは値下げなしの証明ではありません。')+
    (v.status==='ok'?table(['経過月','値下げ記録あり：対象','同：1か月以内の成約','値下げ記録なし：対象','同：1か月以内の成約'],
      (v.months||[]).map(m=>[months(m.month),units(m.reduced?.total),units(m.reduced?.sold),units(m.noRecorded?.total),units(m.noRecorded?.sold)])):note('比較できる値下げ履歴は不足しています。')));
}

const rawAmount = n=>Number.isFinite(n)?yen(n):'未記録';
function sourceTable(rows) {
  return table(['商品名','カテゴリー','ブランド','仕入日','販売開始日','販売終了日','仕入単価','成約日','実売単価','在庫状況','販売経路','販売手数料','配送費','整備費','現在の価格','数量','明細ID'],
    rows.map(r=>[r.name||'未記録',r.category||'未分類',r.brand||'未記録',r.purchaseDate||'未記録',r.saleStartDate||'未記録',r.saleEndDate||r.saleDate||'未記録',rawAmount(r.purchaseCost),
      r.saleDate||'—',rawAmount(r.salePrice),r.status==='stock'?'在庫中':r.status==='sold'?'販売済':r.status==='closed'?'廃棄・無償提供':'不明',
      r.status==='sold'?channelNames[r.channel]||'チャネル不明':'—',rawAmount(r.fee),rawAmount(r.shipping),
      rawAmount(r.maintenance),rawAmount(r.currentPrice),units(r.quantity),r.id||'未記録']));
}
export function pageSourceRows(rows,query='',requestedPage=0) {
  const normalize=s=>String(s??'').normalize('NFKC').toLocaleLowerCase('ja-JP');
  const term=normalize(query.trim());
  const found=term?rows.filter(r=>[r.id,r.name,r.brand,r.category].some(v=>normalize(v).includes(term))):rows;
  const pages=Math.ceil(found.length/50), page=Math.min(Math.max(0,requestedPage),Math.max(0,pages-1));
  return {rows:found.slice(page*50,(page+1)*50),count:found.length,page,pages};
}
function sourceSample(dataset) {
  if (!Array.isArray(dataset?.records) || !dataset.records.length) return '';
  const first=pageSourceRows(dataset.records);
  return detail('使用明細を確認（'+records(first.count)+'）',
    '<div data-evidence-browser><div class="tools"><label>商品名・カテゴリー・ブランド・IDで検索 '+
    '<input type="search" data-source-search></label></div><div data-source-table>'+sourceTable(first.rows)+'</div>'+
    '<div class="pager"><button type="button" data-source-prev disabled>前へ</button>'+
    '<span data-source-position role="status">'+esc(records(first.count)+' ／ 1 / '+first.pages+'ページ')+'</span>'+
    '<button type="button" data-source-next'+(first.pages<=1?' disabled':'')+'>次へ</button></div></div>');
}
export function bindEvidenceRows(root,dataset) {
  const controls=root?.querySelector('[data-evidence-browser]');
  if (!controls || !Array.isArray(dataset?.records) || controls.dataset.bound==='1') return;
  controls.dataset.bound='1';
  const query=controls.querySelector('[data-source-search]'), body=controls.querySelector('[data-source-table]');
  const previous=controls.querySelector('[data-source-prev]'),next=controls.querySelector('[data-source-next]');
  const status=controls.querySelector('[data-source-position]');
  let page=0;
  function paint(requested) {
    const shown=pageSourceRows(dataset.records,query.value,requested); page=shown.page;
    body.innerHTML=shown.count?sourceTable(shown.rows):note('この条件に一致する明細はありません。');
    status.textContent=records(shown.count)+(shown.pages?' ／ '+(page+1)+' / '+shown.pages+'ページ':'');
    previous.disabled=page===0;next.disabled=page+1>=shown.pages;
  }
  query.addEventListener('input',()=>paint(0));
  previous.addEventListener('click',()=>paint(page-1));
  next.addEventListener('click',()=>paint(page+1));
}

export function renderValidation(history,verification,dataset,settings,simulation) {
  if (!history) return note('実績データの読込後に表示します。');
  const c=history.coverage, excluded=history.excluded, basis=history.bandBasis;
  const from=history.throughput?.firstDate, to=history.asOf||dataset?.asOf||verification?.end;
  const threshold=settings?.minBandSamples ?? 20;
  const sources=dataset?.sources||[];
  const describedSources=Array.isArray(sources)?sources.flatMap(s=>{
    if (typeof s==='string') return [s];
    if (!s || typeof s!=='object') return [];
    return [[s.name||s.label||s.source,s.description||s.note].filter(x=>typeof x==='string').join(' ／ ')].filter(Boolean);
  }):[];
  const modelNotes=simulation?.notes;
  const sourceCoverage=dataset?.coverage||{};
  const listNotes = notes => Array.isArray(notes) && notes.some(s=>typeof s==='string')
    ? '<ul>'+notes.filter(s=>typeof s==='string').map(s=>'<li>'+esc(s)+'</li>').join('')+'</ul>' : '';
  const upstreamExcluded=Object.entries(sourceCoverage.excluded||{}).filter(([,amount])=>Number.isFinite(amount));
  const sourceNotes=listNotes(dataset?.notes), expenseNotes=listNotes(dataset?.settingsEvidence?.notes);
  const costsSources=listNotes(dataset?.settingsEvidence?.sources);
  const pctCost=pct(settings?.normalCostRatio);
  return section('前年に選んだ期限を翌年の記録で検証',policyBacktest(verification?.policyBacktest))+
    markdownEvidence(history.markdown)+
    section('販売確率の期間外検証',validationScore(verification))+
    section('使用した自社実績',note('日付の分かる仕入れは'+(from||'未確認')+'以降、集計基準日は'+(to||'未確認')+'です。')+
      (describedSources.length?'<ul>'+describedSources.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ul>':'')+
      table(['原本明細数','取り込んだ明細','分析対象の明細','分析対象数量','販売済','未販売','販売期間の推定に使えた数量'],
        [[records(sourceCoverage.sourceRows??c.inputRows),records(c.inputRows),records(c.analyzedRows),units(c.analyzedUnits),units(c.soldUnits),units(c.stockUnits),units(c.survivalUnits)]])+
      (sourceNotes?detail('データの出典・照合方法',sourceNotes):'')+
      (upstreamExcluded.length?detail('取り込み時に除外した明細',table(['除外理由','明細数'],upstreamExcluded.map(([k,v])=>[k,records(v)]))):'')+
      ((expenseNotes||costsSources)?detail('費用・設定初期値の根拠',costsSources+expenseNotes):'')+
      sourceSample(dataset)+detail('対象外・日付不整合の内訳',table(['理由','明細数'],
        Object.entries(excludeLabels).map(([k,label])=>[label,records(excluded[k])]))))+
    section('項目の取得状況',auditFields(history,dataset)+note('支出額の記録が欠ける商品は実質利益を未算出とし、実績の合計には金額を確認できた商品を含めます。数量不明は1点に換算せず別枠で件数を表示します。'))+
    section('計算方法と推定条件',
      '<dl><dt>保管期間・販売期間・販売確率</dt><dd>保管費は仕入日から成約日または基準日までの保有期間で計算します。販売期間と販売確率は登録された販売開始日から測り、開始日欠損を仕入日で補いません。未販売商品は基準日まで観察した在庫として残します。通常販売・業者間販売・経路不明の販売を別々の退出として推定します。12か月超では実際に観察された在庫月数と販売件数から月間退出率を推定します。廃棄日の信頼できる記録がないため、廃棄の退出率は実績から推定できません。</dd>'+
      '<dt>販売先不明の扱い</dt><dd>販売先が不明でも売れた事実は滞留率に反映します。通常・業者の内訳には、それぞれで確認できた成約だけを数えるため、表示する経路別の確率は未分類成約の分だけ低くなり得ます。</dd>'+
      '<dt>価格帯</dt><dd>仕入時に分かる販売予定価格を用いた数量は'+esc(units(basis.initialPrice))+'、仕入原価÷設定原価率（'+esc(pctCost)+'）で見積もった数量は'+esc(units(basis.costProxy))+'、価格帯不明は'+esc(units(basis.unknown))+'です。各帯に保有期間既知の明細が'+esc(records(threshold))+'以上あり、通常販売と正の保有期間を観測した場合に価格帯を分けます。その他はカテゴリーの販売曲線を使用します。</dd>'+
      '<dt>粗利益と実質商品利益</dt><dd>粗利益は実売額から仕入原価を引いた額です。実質利益はさらに販売手数料、会社負担の配送費、整備費、保有期間に配賦した保管費を控除します。未販売在庫はそれまでの整備費・配賦保管費を計上します。</dd>'+
      '<dt>スペースと資金の収益</dt><dd>商品別の保管費は月額保管単価×保有月数です。スペースあたり月間収益は対象商品の実質利益合計を延べ椅子換算スペース・月で割ります。年間資金収益率は実質利益合計×12÷延べ仕入原価・月です。面積や原価が不明な商品は該当する比率の分子・分母からともに外します。</dd>'+
      '<dt>営業利益の費用区分</dt><dd>固定賃料方式は全社費用に倉庫賃料を計上します。商品別の配賦保管費はスペース評価に使い、全社費用に加算しません。</dd></dl>'+
      (Array.isArray(modelNotes)&&modelNotes.length?detail('今回の試算条件','<ul>'+modelNotes.filter(s=>typeof s==='string').map(s=>'<li>'+esc(s)+'</li>').join('')+'</ul>'):''));
}
