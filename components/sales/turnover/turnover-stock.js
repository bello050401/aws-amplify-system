import {fmt,months,table,yen} from './turnover-charts.js';

const note=text=>'<p class="note">'+text+'</p>';

/** Registered current inventory values; no hypothetical replacement decisions. */
export function renderStockRows(rows) {
  if (!Array.isArray(rows) || !rows.length) return note('この条件に一致する現在庫はありません。');
  return note('現在庫の登録値と、基準日までの経過期間です。仕入原価・販売価格・配賦保管費は1点あたりです。日付や金額が未登録の場合は未算出と表示します。')+
    table(['商品','ブランド','カテゴリー','数量','仕入日','販売開始日','仕入原価','現在の販売価格','仕入からの保管期間','販売開始からの期間','累積配賦保管費'],
      rows.map(r=>[r.name,r.brand||'未記録',r.category||'未分類',fmt(r.quantity,'点',1),r.purchaseDate||'未記録',r.saleStartDate||'未記録',
        yen(r.purchaseCost),yen(r.currentPrice),months(r.ageMonths),months(r.saleAgeMonths),yen(r.cumulativeStorage)]),{classes:['name']})+
    note('配賦保管費は登録された保管費条件による参考額です。');
}
