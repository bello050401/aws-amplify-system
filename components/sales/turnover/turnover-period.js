import {esc,fmt,table,yen} from './turnover-charts.js';

const units=value=>fmt(value,'点');
const records=value=>fmt(value,'件');
const days=value=>fmt(value,'日',1);
const note=text=>'<p class="note">'+esc(text)+'</p>';
const channels={retail:'通常販売',wholesale:'業者間販売',unknown:'チャネル不明'};

/** Sales are grouped by completion month; purchases by the actual procurement month. */
export function renderSalesPeriod(history,category='') {
  const select=row=>category?row.categories?.[category]:row;
  const sales=new Map((history?.monthlySaleDurations||[]).flatMap(row=>{
    const value=select(row);return value?[[row.month,value]]:[];
  }));
  const purchases=new Map((history?.monthlyPurchases||[]).flatMap(row=>{
    const value=select(row);return value?[[row.month,value]]:[];
  }));
  const months=[...new Set([...sales.keys(),...purchases.keys()])].sort().reverse();
  const rows=months.map(month=>{
    const sale=sales.get(month),purchase=purchases.get(month);
    const missing=purchase?[purchase.missingCostUnits?'原価不明 '+units(purchase.missingCostUnits):'',purchase.missingQuantityRecords?'数量不明 '+records(purchase.missingQuantityRecords):''].filter(Boolean).join('・'):'';
    const cost=!purchase?'仕入れなし':Number.isFinite(purchase.totalCost)?yen(purchase.totalCost):
      '未算出（判明分の小計 '+yen(purchase.knownCost)+(missing?'／'+missing:'')+'）';
    return [month,sale?days(sale.meanDays):'—',sale?days(sale.medianDays):'—',sale?units(sale.datedUnits)+' / '+units(sale.units):'成約なし',cost];
  });
  const saleExclusions=history?.monthlySaleDurationExclusions||{};
  const purchaseExclusions=history?.monthlyPurchaseExclusions||{};
  const exclusionLabels={missingDate:'仕入日欠損',invalidDate:'仕入日不正',futureDate:'基準日後の仕入れ',returned:'返品',unknownStatus:'在庫状況不明',unclassified:'カテゴリー未分類',rugs:'ラグ・カーペット'};
  return '<section class="block"><h3>月別の平均・中央値と実際の仕入額</h3>'+
    (history?.asOf?note('集計基準日：'+history.asOf+'。基準月の実績はこの日までです。'):'')+
    note('対象：'+(category||'全カテゴリー')+'。販売期間は登録された販売開始日から成約日までの日数です。成約月ごとに数量で加重した平均・中央値を表示します。仕入額は同じ月に仕入れた商品の仕入原価×数量で、販売した商品の原価とは集計月が異なります。')+
    (rows.length?table(['月','平均販売日数','販売日数の中央値','日数算出数量 / 成約数量','実際の仕入額'],rows):note('このカテゴリーで月別に集計できる販売・仕入実績はありません。'))+
    note('仕入原価または数量が欠ける月の仕入額は未算出です。判明分の小計を総額として扱いません。成約日がない販売は月別集計から、販売開始日の欠損・日付不整合は日数集計から除きます。販売前の準備期間は含めません。')+
    '<details><summary>販売日数の算出対象とチャネル内訳</summary>'+
    table(['成約月','チャネル','成約数量','日数算出数量','平均販売日数','販売日数の中央値','開始日欠損の数量','日付不整合の数量'],
      [...sales].flatMap(([month,sale])=>Object.entries(channels).map(([key,label])=>{
        const value=sale.channels?.[key]||{};
        return [month,label,units(value.units),units(value.datedUnits),days(value.meanDays),days(value.medianDays),units(value.missingStartUnits),units(value.invalidDateUnits)];
      })))+
    note('全カテゴリーで成約日不明の販売：'+units(saleExclusions.missingEndUnits)+'／'+records(saleExclusions.missingEndRecords)+'。')+'</details>'+
    '<details><summary>月別仕入額の算出対象と除外理由</summary>'+
    table(['仕入月','仕入明細数','仕入数量','原価判明の数量','原価判明分の小計','原価不明の数量','数量不明の明細'],months.filter(month=>purchases.has(month)).map(month=>{
      const purchase=purchases.get(month);
      return [month,records(purchase.recordCount),units(purchase.units),units(purchase.costKnownUnits),yen(purchase.knownCost),units(purchase.missingCostUnits),records(purchase.missingQuantityRecords)];
    }))+note('以下の除外理由は全カテゴリーの内訳です。')+
    table(['理由','明細数','数量'],Object.entries(exclusionLabels).map(([key,label])=>[label,records(purchaseExclusions[key]?.recordCount),units(purchaseExclusions[key]?.units)]))+
    '</details></section>';
}
