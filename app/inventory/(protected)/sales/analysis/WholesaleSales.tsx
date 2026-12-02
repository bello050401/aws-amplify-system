'use client';

import {useState} from 'react';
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
  const W=660,H=240,left=62,right=16,top=18,bottom=34;
  const amounts = points.flatMap(p=>[p.sales,p.cost]).filter((n):n is number=>n!==null);
  const max = Math.max(1,...amounts),min = Math.min(0,...amounts),span=max-min;
  const x = (i:number) => left+i/Math.max(1,points.length-1)*(W-left-right);
  const y = (n:number) => top+(max-n)/span*(H-top-bottom);
  function paths(key:'sales'|'cost') {
    let open=false;
    return points.map((point,i)=>{
      const amount=point[key];
      if(amount===null){open=false;return '';}
      const command=(open?'L':'M')+x(i)+','+y(amount);open=true;return command;
    }).join(' ');
  }
  const chosen = points.find(p=>p.date===selected);
  return <div className="wholesale-trend">
    <h3>売上・原価の推移（日別）</h3>
    <p className="analysis-note"><span className="wholesale-sales-key">● 売上（手数料控除後）</span>　<span className="wholesale-cost-key">● 原価</span></p>
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="選択期間の業販売上と原価の日別折れ線グラフ">
      {[0,.5,1].map(f=>{const value=min+span*f;return <g key={f}><line x1={left} x2={W-right} y1={y(value)} y2={y(value)} stroke="#e2e9e4"/><text x={left-6} y={y(value)+4} textAnchor="end" fontSize="11" fill="#526359">{Math.round(value).toLocaleString('ja-JP')}</text></g>})}
      {(['sales','cost'] as const).map(key=><g key={key} stroke={key==='sales'?'#245e50':'#b16b35'}><path d={paths(key)} fill="none" strokeWidth="2.5"/>{points.map((point,i)=>point[key]===null ? null : <circle key={point.date} cx={x(i)} cy={y(point[key]!)} r={points.length===1?4:2} onPointerDown={()=>setSelected(point.date)}><title>{point.date+' '+(key==='sales'?'売上 ':'原価 ')+yen(point[key])}</title></circle>)}</g>)}
      {[0,Math.floor((points.length-1)/2),points.length-1].filter((i,p,a)=>a.indexOf(i)===p).map(i=><text key={i} x={x(i)} y={H-10} textAnchor={i===0?'start':i===points.length-1?'end':'middle'} fontSize="11" fill="#526359">{points[i]?.date.replaceAll('-','/')}</text>)}
    </svg>
    <label className="analysis-field">日別金額を確認<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">日付を選択</option>{points.map(p=><option key={p.date}>{p.date}</option>)}</select></label>
    {chosen && <p aria-live="polite" className="analysis-note">{chosen.date} · 売上 {yen(chosen.sales)} · 原価 {yen(chosen.cost)}</p>}
    <p className="analysis-note">売上のない日は0円。金額未確認の日は線を途切れさせています。</p>
  </div>;
}
