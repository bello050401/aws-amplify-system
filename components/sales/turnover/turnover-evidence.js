import {chart, esc, fmt, months, pct, table, yen} from './turnover-charts.js';

const units = n => fmt(n,'点');
const records = n => fmt(n,'件');
const percentagePoints = value => Number.isFinite(value) ? value*100 : null;
const section = (heading, content) => '<section class="block"><h3>'+esc(heading)+'</h3>'+content+'</section>';
const note = text => '<p class="note">'+esc(text)+'</p>';
const detail = (heading, body) => '<details><summary>'+esc(heading)+'</summary>'+body+'</details>';
const channelNames = {retail:'通常販売',wholesale:'業者間販売',unknown:'チャネル不明'};
const fieldLabels = {purchaseDate:'仕入日',purchaseCost:'仕入原価',saleDate:'販売日',salePrice:'実売価格',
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
  const groups=history?.groups || [];
  if (!groups.length) return section('カテゴリー実績',note('基準日までにカテゴリーと数量を特定できた実績がありません。'));
  const selected=groups.find(g=>g.category===selectedCategory)||groups[0];
  const name=selected.category, monthLabels=selected.months.map(x=>x.month+'か月');
  const bands=history.bands.filter(g=>g.category===name),saleBands=history.salePriceBands.filter(g=>g.category===name);
  const probability=chart(name+'の販売確率と滞留率',monthLabels,[
    {name:'月初在庫の通常販売確率',values:selected.months.map(x=>percentagePoints(x.retailProbability))},
    {name:'月初在庫の業者間販売確率',values:selected.months.map(x=>percentagePoints(x.wholesaleProbability))},
    {name:'仕入時からの滞留率',values:selected.months.map(x=>percentagePoints(x.retainedProbability))}
  ],{unit:'%'});
  const netMeasured=groups.some(g=>Number.isFinite(g.spaceAnnualReturn));
  const productivity=chart(netMeasured?'カテゴリー別の年間スペース収益':'カテゴリー別の年間スペース収益（販売費・整備費控除前）',
    groups.map(g=>g.category),[{name:netMeasured?'椅子1脚分あたりの年間実質収益':'椅子1脚分あたりの保管費控除後粗利益',
      values:groups.map(g=>netMeasured?g.spaceAnnualReturn:g.spaceAnnualBeforeSellingCosts)}],{unit:'円',bars:true})+
    (netMeasured?'':note('商品別の販売・整備費が不足しているため、この図は粗利益から配賦保管費を引いた段階の金額です。'));
  const thresholdHeader=simulation?.optimized?.metrics?.funding==='shortfall'?'参考保有期間（資金手当て前提）':'推奨保有期間';
  const timing=table(['カテゴリー',thresholdHeader,'在庫','通常販売済','業者販売済','販売先不明','確認できた保有期間',
    '販売済の平均保有','全在庫の保有中央値','12か月までの制限平均保有'],
    groups.map(g=>[g.category,recommendation(simulation,g.category),units(g.stockUnits),units(g.retailSoldUnits),units(g.wholesaleSoldUnits),
      units(g.unknownSoldUnits),units(g.coverage.survivalUnits),months(g.meanSoldMonths),months(g.medianMonths),months(g.restrictedMeanMonths)]));
  const monthly=table(['保有月','月初の対象','通常販売','業者間販売','チャネル不明販売','観察終了・未販売','通常販売確率','滞留率'],
    selected.months.map(m=>[months(m.month),units(m.atRisk),units(m.retail),units(m.wholesale),units(m.unknown),units(m.censored),pct(m.retailProbability),pct(m.retainedProbability)]));
  const bandCohorts=bands.length
    ? financialTable(bands,true)+table(['取得時の価格帯','在庫','通常販売済','中央値','保有1か月目の通常販売確率'],
      bands.map(g=>[g.band,units(g.stockUnits),units(g.retailSoldUnits),months(g.medianMonths),pct(g.months[0].retailProbability)]))
    : note('このカテゴリーの価格帯は標本が足りないため、予測にはカテゴリー全体の実績を使います。');
  const realized=saleBands.length?financialTable(saleBands,true):note('実売金額の標本数が基準に達した価格帯はありません。');
  return '<div class="charts">'+probability+productivity+'</div>'+
    section('保有期間と販売数量',timing+note('中央値は未販売在庫も含めた推定値です。観測期間内に半数が退出していない区分は未算出です。')+
      (simulation?.optimizationBasis==='contribution'?note('暫定の月数は、確認・設定できた費用を控除した貢献利益による試算です。営業利益での判定に必要な費用は設定画面で確認できます。'):''))+
    section('カテゴリー別の収益',financialTable(groups)+note('原価率は仕入原価と実売価格の両方がある商品の金額合計から計算します。実質利益は費用が確認できた商品の合計です。算出対象の点数も併せて確認できます。'))+
    section('販売チャネル別の実績',channelTable(groups))+
    section(name+'の価格帯',note('予測は仕入時点で判定できる価格帯から計算します。初回の販売予定価格がない場合は仕入原価を通常販売の基準原価率で割って分類します。')+
      bandCohorts+detail('成約時の実売価格帯別の収益',realized+note('成約した商品の金額で分けた集計です。未販売在庫の販売確率を推定するときは取得時の区分を使います。'))) +
    section(name+'の月別内訳',monthly+
      note('販売確率の分母はその月の開始時に残っていた数量です。滞留率は仕入れ時点の在庫が各月末にも残る割合です。観察が途中で終わり、その月末まで追えない場合は未算出です。')+
      (selected.tail?note('12か月を超えた在庫は'+records(selected.tail.recordCount)+'、延べ'+fmt(selected.tail.exposureUnitMonths,'点・月',1)+
        'を観測しました。この区間の翌月通常販売確率は'+pct(selected.tail.retailProbability)+'です。'):''));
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

const rawAmount = n=>Number.isFinite(n)?yen(n):'未記録';
function sourceTable(rows) {
  return table(['商品名','カテゴリー','ブランド','仕入日','仕入単価','成約日','実売単価','在庫状況','販売経路','販売手数料','配送費','整備費','現在の価格','数量','明細ID'],
    rows.map(r=>[r.name||'未記録',r.category||'未分類',r.brand||'未記録',r.purchaseDate||'未記録',rawAmount(r.purchaseCost),
      r.saleDate||'—',rawAmount(r.salePrice),r.status==='stock'?'在庫中':r.status==='sold'?'販売済':'不明',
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
  return section('販売確率の期間外検証',validationScore(verification))+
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
      '<dl><dt>保有期間・販売確率</dt><dd>仕入日から成約日または基準日までを暦月で測ります。未販売商品はその日まで観察した在庫として残します。通常販売・業者間販売・経路不明の販売を別々の退出として、各時点の在庫数から月内の累積発生確率を推定します。同日なら売却を先に処理します。12か月超では、12か月を過ぎて実際に観察された延べ在庫月数と販売件数から一定の月間退出率を推定します。</dd>'+
      '<dt>販売先不明の扱い</dt><dd>販売先が不明でも売れた事実は滞留率に反映します。通常・業者の内訳には、それぞれで確認できた成約だけを数えるため、表示する経路別の確率は未分類成約の分だけ低くなり得ます。</dd>'+
      '<dt>価格帯</dt><dd>仕入時に分かる販売予定価格を用いた数量は'+esc(units(basis.initialPrice))+'、仕入原価÷設定原価率（'+esc(pctCost)+'）で見積もった数量は'+esc(units(basis.costProxy))+'、価格帯不明は'+esc(units(basis.unknown))+'です。各帯に保有期間既知の明細が'+esc(records(threshold))+'以上あり、通常販売と正の保有期間を観測した場合に価格帯を分けます。その他はカテゴリーの販売曲線を使用します。</dd>'+
      '<dt>粗利益と実質商品利益</dt><dd>粗利益は実売額から仕入原価を引いた額です。実質利益はさらに販売手数料、会社負担の配送費、整備費、保有期間に配賦した保管費を控除します。未販売在庫はそれまでの整備費・配賦保管費を計上します。</dd>'+
      '<dt>スペースと資金の収益</dt><dd>商品別の保管費は月額保管単価×保有月数です。スペースあたり月間収益は対象商品の実質利益合計を延べ椅子換算スペース・月で割ります。年間資金収益率は実質利益合計×12÷延べ仕入原価・月です。面積や原価が不明な商品は該当する比率の分子・分母からともに外します。</dd>'+
      '<dt>営業利益の費用区分</dt><dd>固定賃料方式は全社費用に倉庫賃料を計上します。商品別の配賦保管費はスペース評価に使い、全社費用に加算しません。</dd></dl>'+
      (Array.isArray(modelNotes)&&modelNotes.length?detail('今回の試算条件','<ul>'+modelNotes.filter(s=>typeof s==='string').map(s=>'<li>'+esc(s)+'</li>').join('')+'</ul>'):''));
}
