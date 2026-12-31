'use client';
import type {AnalysisPorts} from '@/lib/inventory/analysisUi/model';
import {useAnalysis} from '@/lib/inventory/analysisUi/useAnalysis';
import {dailyPurchaseRequest,dailyPurchaseResult,purchaseDisplay,purchaseYen} from '@/lib/inventory/analysisUi/dailyPurchase';
const money=(n:number|null)=>n===null?'未確定':purchaseYen(n);
const pieces=(n:number|null)=>n===null?'未確定':n+'点';
export function DailyPurchaseCosts({month,load,offline=false}:{month:string;load:AnalysisPorts['load']|undefined;offline?:boolean}) {
  const read=useAnalysis(load,dailyPurchaseRequest(month),!offline);
  const result=read.data && dailyPurchaseResult(month,read.data);
  const daily=result?.status==='ok'?result.acquisitionDaily:undefined;
  const total=daily?.total;
  return <section aria-label="日別仕入原価" className="rounded-xl border border-gray-200 bg-white p-4">
    <h2 className="text-base font-semibold">日別仕入原価</h2>
    {!result?<p className="mt-3 text-sm text-gray-500">読み込み中…</p>:result.status!=='ok'?<div className="mt-3 text-sm text-gray-500"><p>{offline?'通信できる状態で確認してください。':result.status==='missing'?'この月の監査済み仕入集計は未作成です。':'仕入集計を取得できませんでした。'}</p><button type="button" onClick={read.retry} disabled={offline} className="mt-2 underline">再読み込み</button></div>:daily&&total&&<>
      <div className="my-4 flex flex-wrap items-baseline justify-between gap-2"><span className="text-sm text-gray-600">{month.replace('-','年')}月 商品仕入{purchaseDisplay(total).label}</span><strong className="text-2xl tabular-nums">{purchaseDisplay(total).total}</strong></div>
      <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm tabular-nums">
        <span>確認済み {purchaseDisplay(total).confirmed}</span>
        <span className="font-semibold text-amber-800">{purchaseDisplay(total).estimate}</span>
        <span>{purchaseDisplay(total).held}</span>
      </div>
      {!!total.provisionalCount&&<p className="mb-2 text-xs text-amber-800">未照合分は登録価格または未登録の落札明細を暫定計上。購入数の裏付けがない旧記録は登録価格1件分のみ。別記の送料は暫定分に加算しません。</p>}
      <p className="text-xs text-gray-500">売却済みも含み、事務所備品は除外。リステージの精算書がある日は、買い合計から入場料を引き、返品・数量変更を精算日に反映します。送料は明細に含まれる分を一度だけ計上します。</p>
      <p className="mt-2 text-xs text-gray-500">集計対象 {total.records}取引・日計 / 数量未確定 {total.unknownQuantity}件。日計を商品別・カテゴリー別ロットに配賦しません。日付不明の創業初期記録は対象外。</p>
      <div className="mt-3 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs text-gray-500"><th className="py-2">仕入日</th><th className="text-right">商品仕入</th><th className="text-right">数量</th><th className="text-right">確認済みロット</th></tr></thead><tbody>{daily.points.map(point=><tr key={point.date} className="border-b last:border-0"><th scope="row" className="py-2 text-left font-normal">{point.date.slice(5).replace('-','/')}</th><td className="text-right tabular-nums">{purchaseDisplay(point).total}
      {!!point.provisionalCount&&<div className="text-xs text-amber-800">{purchaseDisplay(point).estimate}</div>}
      {purchaseDisplay(point).held&&<div className="text-xs text-gray-500">{purchaseDisplay(point).held}</div>}</td><td className="text-right">{point.unknownQuantity===point.records?'未確定':point.quantity+'点'}{point.unknownQuantity>0&&point.unknownQuantity<point.records?'＋未確定':''}</td><td className="text-right">{point.unknownLots===point.records?'未確定':point.lots}{!!point.unknownLots&&point.unknownLots<point.records?'＋未確定':''}</td></tr>)}</tbody></table></div>
      {!daily.points.length&&<p className="mt-3 text-sm text-gray-500">この月の仕入記録はありません。</p>}
      <details className="mt-4 text-xs"><summary>日計原本・事務所備品・未確定の内訳</summary><ul className="mt-2 space-y-3">{daily.audit?.map((entry,index)=><li key={index}><strong>{entry.date} {entry.supplier||'仕入先未記録'}</strong><p>{entry.status==='excluded'?'対象外：':''}{entry.basis}</p>{!!entry.provisionalAmount&&<p className="font-semibold text-amber-800">未照合・合計に含む {money(entry.provisionalAmount)} ／ {entry.provisionalBasis}</p>}{entry.lotIds.length>0&&<p className="break-all text-gray-500">明細ID {entry.lotIds.map(id=>id.split(/[:#]/).at(-1)).join('、')}</p>}<p>原本全体 {money(entry.amount)} / {pieces(entry.quantity)} · 商品仕入 {money(entry.merchandiseAmount)} / {pieces(entry.merchandiseQuantity)} · 事務所備品 {money(entry.otherAmount)} / {pieces(entry.otherQuantity)}</p>{entry.issues.map(issue=><p key={issue} className="text-amber-800">{issue}</p>)}</li>)}</ul></details>
      <p className="mt-3 text-xs text-gray-500">集計日時：{result.metadata.asOf} / 未確認の記録は0円とみなしません。商品別分析は確認できた原本ロットのみのため、日計と一致しない場合があります。</p>
    </>}
  </section>;
}
