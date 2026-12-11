'use client';

import {useState} from 'react';
import {wholesaleCumulative} from '../../../../../lib/inventory/analysisUi/wholesaleCumulative';
import type {WholesaleSummary} from '@/lib/inventory/analysis/types';

const yen = (value:number|null) => value===null ? '—' : value.toLocaleString('ja-JP')+'円';

export function WholesaleSales({summary}:{summary?:WholesaleSummary}) {
  return <section className="analysis-card wholesale-sales" aria-label="業販売上">
    <h2>業販売上</h2>
    <p className="analysis-note">リステージ・トレファク業者間・バッタヤ・その他の業者。上で選択した売上期間の販売終了日で集計しています。</p>
    {!summary ? <p role="status">業販の集計は更新待ちです。</p> : <>
      <div className="wholesale-totals">
        {[['売上（手数料控除後）',yen(summary.sales)],['原価',yen(summary.cost)],['粗利',yen(summary.profit)],['原価率',summary.costRate===null?'—':summary.costRate.toFixed(1)+'%']].map(([label,value])=><div key={label}><span>{label}</span><strong>{value}</strong></div>)}
      </div>
      <p className="analysis-note">{summary.records.toLocaleString('ja-JP')}件 · 登録された販売手数料を控除。原価は登録購入金額の合計です。</p>
      <table className="wholesale-table">
        <caption>販売先別の業販売上</caption>
        <thead><tr>{['販売先','売上（手数料控除後）','原価','粗利','原価率'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{[...summary.markets,{label:'合計',...summary}].map(row=><tr key={row.label}><th scope="row">{row.label}</th>{[['売上（手数料控除後）',yen(row.sales)],['原価',yen(row.cost)],['粗利',yen(row.profit)],['原価率',row.costRate===null?'—':row.costRate.toFixed(1)+'%']].map(([label,value])=><td key={label} data-label={label}>{value}</td>)}</tr>)}</tbody>
      </table>
      {(summary.unknownSales>0 || summary.unknownCost>0) && <p role="status" className="analysis-note">売上・手数料未確認 {summary.unknownSales}件 · 原価未登録 {summary.unknownCost}件。未確認の金額と、それを使う粗利・原価率は「—」で表示します。</p>}
      {summary.records===0 ? <p className="analysis-note">この期間の業販売上はありません。</p> : <WholesaleTrend key={summary.points[0]?.date+':'+summary.points.at(-1)?.date} points={summary.points}/>}
    </>}
  </section>;
}

function WholesaleTrend({points}:{points:WholesaleSummary['points']}) {
  const [selected,setSelected] = useState('');
  const chart=wholesaleCumulative(points);
  const {width:W,height:H,left,right,min,span,x,y}=chart;
  const chosen = points.find(p=>p.date===selected);
  const cumulativeChosen = chart.cumulative.find(p=>p.date===selected);
  return <div className="wholesale-trend">
    <h3>売上・原価の累計推移</h3>
    <p className="analysis-note"><span className="wholesale-sales-key">● 累計売上（手数料控除後）</span>　<span className="wholesale-cost-key">● 累計原価</span></p>
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="選択期間の業販の累計売上と累計原価の折れ線グラフ（共通の円軸）">
      {[0,.5,1].map(f=>{const value=min+span*f;return <g key={f}><line x1={left} x2={W-right} y1={y(value)} y2={y(value)} stroke="#e2e9e4"/><text x={left-6} y={y(value)+4} textAnchor="end" fontSize="11" fill="#526359">{Math.round(value).toLocaleString('ja-JP')}</text></g>})}
      <line x1={left} x2={W-right} y1={chart.baseline} y2={chart.baseline} stroke="#526359"/>
      {(['sales','cost'] as const).map(key=><g key={key}>
        <path d={chart.path(key)} fill="none" stroke={key==='sales'?'#245e50':'#b16b35'} strokeWidth="2"/>
        {chart.cumulative.map((point,i)=>point[key]===null?null:<circle key={point.date} cx={x(i)} cy={y(point[key])} r={point.date===selected?4:2} fill={key==='sales'?'#245e50':'#b16b35'} onPointerDown={()=>setSelected(point.date)}><title>{point.date+' '+(key==='sales'?'累計売上 ':'累計原価 ')+yen(point[key])}</title></circle>)}
      </g>)}
      {[0,Math.floor((points.length-1)/2),points.length-1].filter((i,p,a)=>a.indexOf(i)===p).map(i=><text key={i} x={x(i)} y={H-10} textAnchor={i===0?'start':i===points.length-1?'end':'middle'} fontSize="11" fill="#526359">{points[i]?.date.replaceAll('-','/')}</text>)}
    </svg>
    <label className="analysis-field">日別金額を確認<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">日付を選択</option>{points.map(p=><option key={p.date}>{p.date}</option>)}</select></label>
    {chosen && <p aria-live="polite" className="analysis-note">{chosen.date} · 当日売上 {yen(chosen.sales)} · 当日原価 {yen(chosen.cost)} · 累計売上 {yen(cumulativeChosen?.sales??null)} · 累計原価 {yen(cumulativeChosen?.cost??null)}</p>}
    <details><summary>日別金額の一覧</summary><table className="wholesale-table"><caption>業販の日別売上・原価（円）</caption><thead><tr><th scope="col">日付</th><th scope="col">売上（手数料控除後）</th><th scope="col">原価</th></tr></thead><tbody>{points.map(point=><tr key={point.date}><th scope="row">{point.date}</th><td data-label="売上">{yen(point.sales)}</td><td data-label="原価">{yen(point.cost)}</td></tr>)}</tbody></table></details>
    <p className="analysis-note">選択期間の初日からの累計売上と、その売上に対応する累計原価を共通の円軸で表示します。売上・原価が0円の日は前日と同額です。未確認の金額がある系列は、その日以降の累計を「—」とし、線を描きません。</p>
  </div>;
}
