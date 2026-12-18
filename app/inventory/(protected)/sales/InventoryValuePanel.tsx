import type {ReactNode} from 'react';
import {donutSegments,type InventoryValue,type InventoryValueView} from '../../../../lib/inventory/inventoryValue';
import {inventoryMonthOptions} from '../../../../lib/inventory/inventoryValueCalendar';
import {formatJstDateTime} from '../../../../lib/inventory/sales';
import {workflowComparison,type WorkflowComparison,type WorkflowMetric} from '../../../../lib/inventory/analysisUi/workflowComparison';
import {signedChange,formatPercentagePointDelta,inventoryScopeNotice} from '../../../../lib/inventory/analysisUi/comparison';

const yen=(n:number)=>'¥'+n.toLocaleString('ja-JP');
const counts=(quantity:number|null|undefined,sku:number|null|undefined)=>`${quantity==null?'—':quantity.toLocaleString('ja-JP')}点・${sku==null?'—':sku.toLocaleString('ja-JP')} SKU`;
const countDelta=(quantity:number|null,sku:number|null)=>`${signedChange(quantity,n=>n.toLocaleString('ja-JP')+'点')}・${signedChange(sku,n=>n.toLocaleString('ja-JP')+' SKU')}`;
const countStyle={fontSize:'clamp(8px,2.2vw,11px)',whiteSpace:'nowrap' as const,fontWeight:400};
const skuScopeNote='区分をまたぐSKUは各区分に含みます。総SKUは重複を除いて数えます。';
export function WorkflowBreakdownComparison({value,comparison,metric}:{value:InventoryValue;comparison:WorkflowComparison;metric:WorkflowMetric}) {
  const title=metric==='amount'?'作業状況別の在庫金額':'作業状況別の在庫数量';
  const display=(n:number)=>metric==='amount'?yen(n):n.toLocaleString('ja-JP')+'点';
  const prior=comparison.prior;
  if(!prior) return <><section className="analysis-card" role="status" aria-label={title+'の比較状況'}><h3>{title}の比較</h3><p>比較日 {comparison.day.replaceAll('-','/')}</p><p>{comparison.status==='loading'?'過去の在庫を読み込み中…':comparison.status==='missing'?'この日の作業状況別の記録はありません。':comparison.status==='expired'?'この集計版は参照期限を過ぎました。':'作業状況別の比較データを取得できませんでした。'}</p></section><Breakdown value={value} metric={metric}/></>;
  const result=workflowComparison(value,prior,metric);
  const known=(v:InventoryValue)=>metric==='quantity'||v.count===0||v.unpricedCount<v.count;
  return <section className="analysis-card analysis-paired-card" aria-label={title+'の比較'}>
    <h3>{title}</h3>
    <p className="analysis-note">比較日 {comparison.day.replaceAll('-','/')} · 過去 → 現在</p>
    {!result.compatible&&<p role="status" className="analysis-note">対象範囲が異なるため増減は算出しません。</p>}
    {inventoryScopeNotice(value,prior)&&<p className="analysis-note">{inventoryScopeNotice(value,prior)}</p>}
    <div className="analysis-paired-rings">{(['prior','current'] as const).map(period=>{
      const capture=period==='prior'?prior:value;
      return <div key={period} className="analysis-paired-period"><h4>{period==='prior'?'過去':'現在'}<small>{formatJstDateTime(capture.asOf)} JST</small></h4>
        <div className="analysis-ring"><svg viewBox="0 0 120 120" role="img" aria-label={(period==='prior'?'過去':'現在')+'・'+title+'・円グラフ'}>
          <circle cx="60" cy="60" r="45" fill="none" stroke="#eef1ef" strokeWidth="16"/>
          {known(capture)&&donutSegments(capture.groups,metric).map(group=><circle key={group.key} cx="60" cy="60" r="45" pathLength="100" fill="none" stroke={group.color} strokeWidth="16" strokeDasharray={`${group.length} ${100-group.length}`} strokeDashoffset={-group.offset} transform="rotate(-90 60 60)"><title>{`${group.label} ${display(group[metric])} ${group.length.toFixed(1)}%`}</title></circle>)}
        </svg><div className="analysis-ring-center"><span>{metric==='amount'?'在庫金額':'在庫数量'}</span><strong>{known(capture)?display(metric==='amount'?capture.total:capture.quantity):'—'}</strong></div></div>
      </div>;
    })}</div>
    <p className="analysis-comparison-total">合計の増減 <strong>{signedChange(result.change,display)}</strong></p>
    <div role="table" className="analysis-paired-table" aria-label={title+'・過去と現在の増減'}>
      <div role="row" className="analysis-paired-row analysis-paired-header"><span role="columnheader">区分</span><span role="columnheader">過去</span><span role="columnheader">現在</span><span role="columnheader">増減</span></div>
      {result.rows.map(row=><div role="row" className="analysis-paired-row" key={row.key}>
        <span role="rowheader" className="analysis-paired-label"><span className="analysis-dot" style={{backgroundColor:row.color}}/>{row.label}</span>
        {(['prior','current'] as const).map(period=><div role="cell" className="analysis-paired-change" key={period}><strong>{row[period].value===null?'—':display(row[period].value)}</strong><small style={countStyle}>{counts(row[period].quantity,row[period].skuCount)}</small><small>{row[period].percent===null?'—':row[period].percent.toFixed(1)+'%'}</small></div>)}
        <div role="cell" className="analysis-paired-change"><strong>{signedChange(row.change,display)}</strong><small style={countStyle}>{countDelta(row.quantityChange,row.skuChange)}</small><small>{formatPercentagePointDelta(row.points)}</small></div>
      </div>)}
    </div>
    {metric==='amount'&&(value.unpricedCount>0||prior.unpricedCount>0)&&<p className="analysis-note">確認できた原価で比較しています。原価未登録：過去 {prior.unpricedCount}件・現在 {value.unpricedCount}件。</p>}
    <p className="analysis-note">増減は現在−過去、ptは構成比の差です。</p><p className="analysis-note">{skuScopeNote}</p>
  </section>;
}
function Breakdown({value:v,metric}:{value:InventoryValue;metric:'amount'|'quantity'}) {
  const amount=metric==='amount',total=amount?v.total:v.quantity;
  const unknown=amount && v.count>0 && v.unpricedCount>=v.count;
  const title=amount?'作業状況別の在庫金額':'作業状況別の在庫数量';
  const display=(n:number)=>amount?yen(n):n.toLocaleString('ja-JP')+'点';
  return <section aria-label={title} className="rounded-2xl border border-slate-200 bg-white px-4 py-5 sm:px-10 sm:py-7">
    <h3 className="text-lg font-semibold">{title}</h3>
    <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-[minmax(0,0.85fr)_1.4fr] md:gap-12">
      <svg viewBox="0 0 120 120" role="img" aria-label={title+'・円グラフ'} className="mx-auto w-full max-w-80">
        <circle cx="60" cy="60" r="45" fill="none" stroke="#eef1ef" strokeWidth="16"/>
        {donutSegments(v.groups,metric).map(g=><circle key={g.key} cx="60" cy="60" r="45" pathLength="100" fill="none" stroke={g.color} strokeWidth="16" strokeDasharray={`${g.length} ${100-g.length}`} strokeDashoffset={-g.offset} transform="rotate(-90 60 60)"><title>{`${g.label} ${display(g[metric])} ${g.length.toFixed(1)}%`}</title></circle>)}
        <text x="60" y="56" textAnchor="middle" fill="#66736d" fontSize="5">{amount?'在庫金額':'在庫数量'}</text>
        <text x="60" y="68" textAnchor="middle" fill="#264e47" fontSize={amount?8:11} fontWeight="600">{unknown ? '—' : display(total)}</text>
      </svg>
      <dl>{v.groups.map(g=><div key={g.key} className="flex items-center gap-3 border-b border-slate-100 py-4 last:border-0">
        <span aria-hidden="true" style={{backgroundColor:g.color}} className="h-3 w-3 shrink-0 rounded-full"/>
        <dt className="flex-1 font-medium">{g.label}</dt>
        <dd className="text-right"><span className="block text-xl font-semibold tabular-nums">{unknown ? '—' : display(g[metric])}</span><span className="block text-slate-500 tabular-nums" style={countStyle}>{counts(g.quantity,g.skuCount)}</span><span className="mt-1 block text-xs text-slate-500 tabular-nums">{unknown ? '—' : (total>0?(g[metric]/total*100).toFixed(1):'0.0')+'%'}</span></dd>
      </div>)}</dl>
    </div>
    <p className="mt-3 text-xs text-slate-500">{skuScopeNote}</p>
  </section>;
}
export function InventoryValuePicker({month,query,action='/inventory/sales'}:{month?:string;query?:Record<string,string>;action?:string}) {
  const hidden = ['view','month','dimension','slice','sliceLabel','generation','detailStart','detailEnd','detailTarget'];
  return <form className="flex flex-wrap items-center gap-2" action={action}>
    <input type="hidden" name="view" value="inventory"/>
    {Object.entries(query??{}).filter(([key])=>!hidden.includes(key)).map(([key,value])=><input key={key} type="hidden" name={key} value={value}/>)}
    <label htmlFor="inventory-month" className="text-sm font-medium">集計時点</label>
    <select id="inventory-month" name="month" defaultValue={month??''} className="rounded-lg border bg-white px-4 py-3">
      <option value="">現在の在庫</option>
      {inventoryMonthOptions().map(m=><option key={m} value={m}>{m.replace('-','年')}月末</option>)}
    </select>
    <button type="submit" className="rounded-lg bg-teal-800 px-5 py-3 text-sm font-bold text-white">表示</button>
  </form>;
}

export function InventoryValueReport({view,analysis,comparison}:{view:InventoryValueView;analysis?:ReactNode;comparison?:WorkflowComparison}) {
  if(view.status!=='ok') return <div role="status" className="rounded-xl border p-6">
    <h2 className="text-lg font-bold">在庫金額</h2>
    <p className="mt-3">{view.status==='missing'?'在庫金額はまだ集計されていません。':'在庫金額を取得できませんでした。再読み込みしてください。'}</p>
  </div>;
  const v=view.value;
  return <div className="max-w-6xl space-y-5 text-slate-800">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="text-sm text-slate-500">{v.month?v.month.replace('-','年')+'月末の在庫金額':'集計時点の在庫金額'}</p>
        <h2 className="mt-1 text-4xl font-semibold tracking-tight tabular-nums text-teal-900">{v.count > 0 && v.unpricedCount >= v.count ? '—' : yen(v.total)}</h2>
        <p className="mt-2 text-sm text-slate-600">{counts(v.quantity,v.skuCount)}</p>{!!v.unknownSkuRecords&&<p className="mt-1 text-xs text-slate-500">SKU未登録 {v.unknownSkuRecords.toLocaleString('ja-JP')}件はSKU数に含みません。</p>}<p className="mt-2 text-sm text-slate-600">登録済みの購入単価をもとに集計した在庫原価です。</p></div>
      <p className="text-right text-xs leading-6 text-slate-500">{formatJstDateTime(v.asOf)} 時点<br/>{v.month?'月末の記録':'12時間ごとに自動集計'}</p>
    </div>
    {v.version===2&&<p role="status" className="text-sm text-amber-800">旧基準で保存された在庫金額です。現在の対象範囲とは異なるため、そのまま比較できません。</p>}
    {analysis}
    {comparison?<WorkflowBreakdownComparison value={v} comparison={comparison} metric="amount"/>:<Breakdown value={v} metric="amount"/>}
    <details className="text-sm text-slate-600">
      <summary className="cursor-pointer py-2">作業状況別の数量を見る</summary>
      {comparison?<WorkflowBreakdownComparison value={v} comparison={comparison} metric="quantity"/>:<Breakdown value={v} metric="quantity"/>}
    </details>
    {v.unpricedCount>0&&<details className="text-xs leading-6 text-slate-600">
      <summary className="cursor-pointer">在庫金額の集計について</summary>
      <p>購入単価を確認できない在庫記録 {v.unpricedCount.toLocaleString('ja-JP')}件は数量のみ計上しています。</p>
    </details>}
  </div>;
}
