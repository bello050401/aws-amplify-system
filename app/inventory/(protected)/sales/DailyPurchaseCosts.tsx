'use client';
import type {AnalysisPorts} from '@/lib/inventory/analysisUi/model';
import {useAnalysis} from '@/lib/inventory/analysisUi/useAnalysis';
import {dailyPurchaseRequest,dailyPurchaseResult,purchaseYen} from '@/lib/inventory/analysisUi/dailyPurchase';
export function DailyPurchaseCosts({month,load,offline=false}:{month:string;load:AnalysisPorts['load']|undefined;offline?:boolean}) {
  const read=useAnalysis(load,dailyPurchaseRequest(month),!offline);
  const result=read.data && dailyPurchaseResult(month,read.data);
  return <section aria-label="日別仕入原価" className="rounded-xl border border-gray-200 bg-white p-4">
    <h2 className="text-base font-semibold">日別仕入原価</h2>
    {!result?<p className="mt-3 text-sm text-gray-500">読み込み中…</p>:result.status!=='ok'?<div className="mt-3 text-sm text-gray-500"><p>{offline?'通信できる状態で確認してください。':result.status==='missing'?'この月の日別仕入集計は未作成です。':'仕入集計を取得できませんでした。'}</p><button type="button" onClick={read.retry} disabled={offline} className="mt-2 underline">再読み込み</button></div>:<>
      <div className="my-4 flex flex-wrap items-baseline justify-between gap-2"><span className="text-sm text-gray-600">{month.replace('-','年')}月 合計{result.summary.unknown.amount>0||result.acquisitionDaily!.unlocatedRecords>0?'（確認できた分）':''}</span><strong className="text-2xl tabular-nums">{result.summary.records>0&&result.summary.unknown.amount===result.summary.records?'不明':purchaseYen(result.summary.amount)}</strong></div>
      <p className="text-xs text-gray-500">仕入取引日（JST）で集計・売却済みも含む。購入原価は取込元の仕入総額、手入力は購入単価×仕入数量。返品・取消は差引。</p>
      <p className="mt-2 text-xs text-gray-500">集計対象 {result.summary.records}件 / 原価不明 {result.summary.unknown.amount}件 / 数量不明 {result.summary.unknown.quantity}件</p>
      {result.acquisitionDaily!.unlocatedRecords>0&&<p className="mt-2 text-xs text-amber-800">日付・仕入根拠を確認できず月別に配賦できない元記録が全体で{result.acquisitionDaily!.unlocatedRecords}件あります。合計には含みません。</p>}
      <div className="mt-3 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs text-gray-500"><th className="py-2">仕入日</th><th className="text-right">原価</th><th className="text-right">数量</th><th className="text-right">ロット</th></tr></thead><tbody>{result.acquisitionDaily!.points.map(point=><tr key={point.date} className="border-b last:border-0"><th scope="row" className="py-2 text-left font-normal">{point.date.slice(5).replace('-','/')}</th><td className="text-right tabular-nums">{point.unknownAmount===point.records?'不明':purchaseYen(point.amount)}{point.unknownAmount>0&&point.unknownAmount<point.records?'＋不明':''}</td><td className="text-right">{point.unknownQuantity===point.records?'不明':point.quantity+'点'}{point.unknownQuantity>0&&point.unknownQuantity<point.records?'＋不明':''}</td><td className="text-right">{point.lots}</td></tr>)}</tbody></table></div>
      {!result.acquisitionDaily!.points.length&&<p className="mt-3 text-sm text-gray-500">この月の確認済み仕入取引はありません。</p>}
      <p className="mt-3 text-xs text-gray-500">集計日時：{result.metadata.asOf} / 未確認の記録は0円とみなしません。</p>
    </>}
  </section>;
}
