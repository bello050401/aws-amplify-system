import {validPendingPaymentSummary, type PendingPaymentSummary} from '@/lib/inventory/pendingPaymentSummary';
import {formatJstDateTime} from '@/lib/inventory/sales';

/** All current pending records, independent of the selected month or list page. */
export function PendingPaymentPanel({summary,asOf,error=false,combined}:{combined?:number|null;summary?:PendingPaymentSummary|null;asOf?:string|null;error?:boolean}) {
  const value=validPendingPaymentSummary(summary)?summary:null;
  const partial=Boolean(value?.unknownPriceCount);
  const amount=value&&(value.count===0||value.count>value.unknownPriceCount)
    ? `¥${value.totalSales.toLocaleString('ja-JP')}`:'—';
  return <section aria-label="未入金合計" className="mb-4 max-w-3xl border border-gray-200 bg-white px-3 py-2.5">
    <h2 className="text-xs text-gray-600">未入金合計（入金待ち・全期間）</h2>
    <p className="mt-1 text-lg font-bold tabular-nums text-gray-900">{amount}{combined!=null&&<span className="inline-block">【¥{combined.toLocaleString("ja-JP")}】</span>}{partial&&amount!=='—'&&<span className="ml-2 text-xs font-normal">（登録済み価格の小計）</span>}</p>
    <p className="text-xs text-gray-500">{value?`${value.count.toLocaleString('ja-JP')}件${partial?`・価格未登録 ${value.unknownPriceCount.toLocaleString('ja-JP')}件（合計未確定）`:''}`:error?'取得できませんでした':'未集計'}</p>
    <p className="mt-1 text-[11px] text-gray-500">{combined!=null&&"【 】内は今月の売上高＋未入金額です。"}集計時点の「入金待ち」全件の登録販売価格です。月・一覧の検索条件には連動しません。{asOf&&` 集計：${formatJstDateTime(asOf)} JST`}</p>
  </section>;
}
