import {chart,esc,fmt,months,pct,table,yen} from './turnover-charts.js';
const note=s=>'<p class="note">'+esc(s)+'</p>';
const action=r=>r.action==='wholesale'?'今、業販を検討（今後'+r.supportedAdditionalMonths+'か月比較・暫定）':r.recommendedMonths!==null?'あと'+months(r.suggestedAdditionalMonths)+'、販売開始から'+months(r.recommendedMonths)+'で業販を再検討'+(r.suggestedWholesaleReviewOn?'（'+r.suggestedWholesaleReviewOn+'）':'（比較内の目安）'):
  r.action==='wait'?'小売を継続・'+(r.reassessOn??'1か月後')+'に再判断':r.action==='conditional'?'条件を確認・'+(r.reassessOn??'1か月後')+'に再判断':'判断材料を補う';
const fields=[['retailPrice','通常成約単価'],['retailFee','通常販売手数料／成約'],['retailShipping','通常配送費／成約'],
  ['wholesaleNet','今の業販手取り（費用控除後）'],['monthlyStorage','月額保有負担（配賦・機会費用）'],['monthlyMaintenance','今後の追加整備費／月']];
function inputs(r){return '<form data-decision-id="'+esc(r.id)+'" class="decision-inputs">'+
  fields.map(([key,label])=>'<label>'+esc(label)+'<input type="number" step="any" '+(key==='wholesaleNet'?'':'min="0" ')+'name="'+key+'" value="'+esc(r.costs[key]??'')+'" placeholder="未確認（ゼロは0と入力）">円／点</label>').join('')+
  '<button type="submit">この仮定で再計算</button></form>'+note('この画面だけの仮定です。保存・業販実行はしません。カテゴリー・価格帯の入力は該当商品の共通仮定に使い、商品入力を優先します。追加整備が不要なら0を明示してください。');}
function details(r){
  const path=r.path,first=path[0],budget=first?.unknownExpenseBudget;
  return '<details class="product-comparison"><summary>'+esc(r.name)+'：月ごとの回収額・費用・根拠</summary>'+
    note('参照：'+(r.groupKey??'未分類')+' ／ 全体'+fmt(r.groupRecords,'明細')+'、現在月齢の生存者 '+fmt(r.probabilitySupport?.atRiskRecords,'推定仕入ロット')+'・'+fmt(r.probabilitySupport?.atRiskUnits,'点')+'。'+(r.match?'ブランド・状態等も一致する実績':'カテゴリー・価格帯の平均（商品の個別需要は未検証）'))+
    note((r.reason??'')+(r.boundaryLimited?' 最良案が観測範囲の最後にあり、期限は未確定です。':'')+' 比較できる今後の期間：'+fmt(r.supportedAdditionalMonths??0,'か月')+'。')+
    note('仕入から '+months(r.ageMonths)+' ／ 販売開始から '+months(r.saleAgeMonths)+'。未売却の1点が翌月小売成約する確率であり、セット全体の完売確率ではありません。')+
    table(['今後の待機期間','販売開始から','その月の小売確率','推定仕入ロット数','今業販の手取り','累計小売回収','累計自然業販回収','期末未売却回収','今後の保有・整備負担','待つ案の合計回収','今業販との差','販売先不明を小売と仮定した差'],
      [['今業販',months(r.saleAgeMonths),'—','—',yen(r.costs.wholesaleNet),'—','—','—','—',yen(r.costs.wholesaleNet),'0円','0円'],
        ...path.map(p=>[months(p.additionalMonths),months(p.listingAge),pct(p.risk.retail),fmt(p.risk.atRiskRecords,'件')+(p.adequate?'':'（不足）'),yen(p.immediateNet),yen(p.retailCash),yen(p.wholesaleCash),yen(p.terminalRecovery),yen(p.futureBurden),yen(p.waitNet),yen(p.delta),yen(p.deltaUpper)])])+
    (path.some(p=>Number.isFinite(p.delta))?chart('今業販に対する期待回収の差（円／点）',['今',...path.map(p=>months(p.additionalMonths))],
      [{name:'待つ案 − 今業販',values:[0,...path.map(p=>p.delta)]}],{unit:'円'}):'')+
    note('あと1か月待つ月額保有・追加整備負担の上限：'+yen(r.breakEvenMonthlyBurden)+'。他の販売費が確認できた場合のみ算出。')+
    (r.bestComparedAdditionalMonths?note('比較内の最大回収案：販売先不明の回収0ならあと'+months(r.bestComparedAdditionalMonths)+'、小売手取りと仮定するとあと'+months(r.alternativeBestAdditionalMonths)+'。範囲の最終月が最大のときは、その月を期限と扱いません。'):'')+
    (r.costs.missing.length?note('未確認費用：'+r.costs.missing.join('・')+'。金額をゼロとは扱いません。'+(Number.isFinite(budget)?'確認済み項目を引いた、未確認費用に使える1か月の期待額は '+yen(budget)+'／点（利益ではありません）。':'')):'')+
    note('生涯利益：未算出。仕入原価 '+yen(r.cost)+'、累積配賦保管費 '+yen(r.cumulativeStorage)+' は参考表示。実支払の累積費用と分け、今後の回収判断には再計上しません。')+
    '<ul>'+r.notes.map(n=>'<li>'+esc(n)+'</li>').join('')+'</ul>'+inputs(r)+'</details>';
}
export function renderStoppingRows(rows){
  if(!rows.length)return note('この条件に一致する商品はありません。');
  return rows.map(r=>'<article class="decision-card"><h4>'+esc(r.name)+'</h4><p class="decision-action">'+esc(action(r))+'</p>'+
    '<dl><div><dt>数量・販売開始から</dt><dd>'+esc(fmt(r.quantity,'点')+' ／ '+months(r.saleAgeMonths))+'</dd></div>'+
    '<div><dt>未売却の1点が翌月小売成約</dt><dd>'+esc(pct(r.probability))+' <small>'+esc(fmt(r.probabilitySupport?.atRiskRecords,'推定仕入ロット')+(r.probabilitySupport?.adequate?'':'・標本不足'))+'</small></dd></div>'+
    '<div><dt>今業販の手取り（仮定）</dt><dd>'+esc(yen(r.costs.wholesaleNet))+'／点</dd></div>'+
    '<div><dt>今後の月額保有負担（仮定）</dt><dd>'+esc(yen(r.costs.monthlyStorage))+'／点</dd></div>'+
    '<div><dt>あと1か月の月額費用上限</dt><dd>'+esc(yen(r.breakEvenMonthlyBurden))+'／点</dd></div>'+
    (r.costs.missing.length?'<div><dt>未確認費用に使える1か月の期待額</dt><dd>'+esc(yen(r.path[0]?.unknownExpenseBudget))+'／点 <small>利益ではありません</small></dd></div>':'')+'</dl>'+
    note(r.reason??'')+details(r)+'</article>').join('');
}
export function renderStoppingOverview(stopping,shared={}){
  const preview=[...(stopping.products??[])].filter(r=>r.probabilitySupport?.adequate)
    .sort((a,b)=>Number(b.candidate)-Number(a.candidate)||(b.saleAgeMonths??0)-(a.saleAgeMonths??0)).slice(0,3);
  return '<section class="block lead"><h3>小売で何か月待ってから、業販に切り替えるか</h3>'+
    note('まず保有中の商品で、今業販する手取りと、各月まで小売で待って残りを業販する期待回収額を比べます。金額は1点単位、今後の費用だけを控除します。')+
    note('費用が未確認でも販売確率と計算できる費用上限を表示します。下の共通仮定または各商品の詳細で見積りを入れると再計算できます。')+
    '<button type="button" data-open="inventory">保有中の商品ごとの判断を見る</button>'+
    '<form data-decision-id="*" class="decision-inputs"><label>全商品に仮定する今後の追加整備費 <input name="monthlyMaintenance" type="number" min="0" step="any" value="'+esc(shared.monthlyMaintenance??'')+'" placeholder="不要なら0を入力">円／点・月</label>'+ 
    '<label>通常配送費 <input name="retailShipping" type="number" min="0" step="any" value="'+esc(shared.retailShipping??'')+'" placeholder="保存条件・実績を使う">円／成約</label>'+
    '<label>通常販売手数料率 <input name="retailFeeRate" data-percent="true" type="number" min="0" max="100" step="any" value="'+esc(Number.isFinite(shared.retailFeeRate)?shared.retailFeeRate*100:'')+'" placeholder="保存条件・実績を使う">%</label><button type="submit">共通の仮定で再計算</button></form>'+
    note('入力は画面内の試算だけに適用。配賦保管費を実際に減らせる家賃とは扱いません。仕入入替による未確認の利益は加算しません。')+'</section>'+
    '<section class="block"><h3>現在庫の判断と、あと1か月待つための費用</h3>'+renderStoppingRows(preview)+
    '<button type="button" data-open="inventory">すべての商品を検索・比較</button></section>'+
    '<details class="block"><summary>カテゴリー・価格帯の目安（販売開始時点）</summary>'+
    note('平均的な1点を販売開始時点から比べる参考です。現在庫には実際の販売月齢を使います。価格帯は初期価格がなければ仕入原価÷設定原価率で推定しています。最終観測月で最大でも、その月を期限とは断定しません。')+
    renderStoppingRows(stopping.categories)+'</details>';
}
