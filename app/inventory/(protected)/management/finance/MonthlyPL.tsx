import {StatementCards} from './StatementCards';
import {ProfitPanel} from './ProfitPanel';
import {PLCharts} from './PLCharts';
import {FlashReport} from './FlashReport';
import {Fragment,useState} from 'react';
import {buildPL,priorPL,kpi,type Detail} from '@/lib/finance/pl';
import type {FinanceSnapshot} from '@/lib/finance/model';
import {endOf,startOf} from '@/lib/finance/closing';
import type {Flash} from '@/lib/finance/flash';
import {statementPeriod} from '@/lib/finance/presentation';

const number=(v:number|null|undefined)=>v==null?'—':v.toLocaleString('ja-JP');
const yen=(v:number)=>number(v)+'円';
const btn=(on:boolean)=>'rounded-lg border px-3 py-2 text-sm font-semibold '+(on?'bg-teal-900 text-white':'bg-white text-slate-700');
type Props={historyRows?:import("@/lib/finance/pl").HistoricalKpi[],single:boolean,setSingle:(v:boolean)=>void,preview:string,show:(x:string)=>void,pick:(x:string)=>void,snapshot:FinanceSnapshot,month:string,details:Detail[],reports:Flash[]};
export function MonthlyPL({historyRows,single,setSingle,preview,show,pick,snapshot:s,month,details,reports}:Props){
 const picked=month,[expanded,setExpanded]=useState('');
 const ledger=s.ledger;
 const history=s.fiscalStatements??[];
 const options=[...new Set([...(ledger?.months.map(x=>x.month)??[]),...history.map(x=>x.end.slice(0,7))])].sort();
 const flashes=reports.filter(f=>!f.final&&f.asOf>=endOf(f.month)&&ledger?.months.some(x=>x.month===f.month)&&!history.some(x=>x.end===endOf(f.month)));
 const f=flashes.find(x=>x.month===preview);
 const m=f?.month??picked;
 const evidence=f??reports.find(x=>x.month===m&&x.final);
 const hasMonth=!!ledger?.months.some(x=>x.month===m);
 const monthly=single&&hasMonth;
 const context=[m,monthly,!!f].join('/');
 const expand=expanded===context;
 const toggle=(open:boolean)=>setExpanded(open?context:'');
 const pl=buildPL(s,details,m,monthly,f);
 const prior=monthly?priorPL(s,details,m):null;
 const comparisons=options.filter(x=>x<=m&&x>=startOf(m).slice(0,7)).map(x=>buildPL(s,details,x,true,f)).filter(x=>x!==null);
 const basis=pl?.flash?'速報予測（未確定）':pl?.confirmed?pl.confirmed+' 確定決算':'MF帳簿（入力途中を含む）';
 function download(){
  if(!pl)return;
  const lines=[[basis,pl.start,pl.end],['科目','内訳（円）','金額（円）'],...pl.rows.map(r=>['detail','expense','adjust'].includes(r.kind)?[r.label,r.value,null]:[r.label,null,r.value])];
  if(pl.range)lines.push(['営業利益の予測範囲',...pl.range]);
  const csv=lines.map(line=>line.map(x=>'"'+String(x??'').replaceAll('"','""')+'"').join(',')).join('\r\n');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}));
  a.download='PL_'+pl.start+'_'+pl.end+(pl.flash?'_速報':'')+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
 }
 return <section aria-label="損益計算書" className="space-y-3">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <h4 className="font-bold">損益計算書（PL）</h4>
   <div className="flex flex-wrap items-center gap-1 text-sm">
    <button className={btn(!monthly)} aria-pressed={!monthly} onClick={()=>setSingle(false)}>期首から</button>
    <button className={btn(monthly)+' disabled:opacity-40'} disabled={!hasMonth} aria-pressed={monthly} onClick={()=>setSingle(true)}>単月</button>
    <button className="rounded-lg border px-2 py-2" disabled={!pl} onClick={download}>CSV出力</button>
   </div>
  </div>
  <div className="flex flex-wrap items-center gap-2 text-sm">
   <button className={btn(!f)} aria-pressed={!f} onClick={()=>show('')}>選択期間</button>
   {!f&&<label className="flex flex-wrap items-center gap-1">{pl?.start??''} 〜
    <select aria-label="損益計算書の終了日" className="rounded-lg border bg-white p-2" value={picked} onChange={e=>{show('');pick(e.target.value);}}>
    {!options.includes(picked)&&<option value={picked}>{picked}（帳簿未取得）</option>}
    {options.map(x=>{const fy=history.find(h=>h.end===endOf(x));return <option key={x} value={x}>{fy?fy.label+'確定 '+fy.end:statementPeriod(x,ledger!.asOf).end}</option>;})}
    </select></label>}
   <div className="ml-auto flex flex-wrap gap-1">{flashes.map(x=><button key={x.month} aria-pressed={m===x.month&&!!f} className={'rounded-lg border border-amber-300 px-3 py-2 font-bold '+(f===x?'bg-amber-800 text-white':'text-amber-900')} onClick={()=>{pick(x.month);show(x.month);}}>{endOf(x.month).slice(flashes.length===1?5:0).replaceAll('-','/')} 速報予測</button>)}</div>
  </div>
  {!pl?<p className="text-sm text-slate-500">対象期間の会計帳簿が揃っていません。</p>:<>
   <p aria-live="polite" className={'text-xs '+(pl.flash?'text-amber-800':'text-slate-600')}>{basis}　{pl.start} 〜 {pl.end}{pl.partial?'（月途中）':''}</p>
   <StatementCards forecast={pl.flash} items={[
    {label:'売上高',value:pl.revenue},
    {label:'売上原価',value:pl.cost,note:'原価率 '+kpi(pl)[1][1]},
    {label:'粗利',value:pl.gross,note:'粗利率 '+kpi(pl)[3][1]},
    {label:'販管費',value:pl.expenses},
    {label:pl.range?'営業利益（中心値）':'営業利益',value:pl.op,highlight:true,note:'営業利益率 '+kpi(pl)[5][1]+(pl.range?' ／ 予測範囲 '+yen(pl.range[0])+' 〜 '+yen(pl.range[1]):'')},
    {label:'当期純利益',value:pl.net}
   ]}/>
   <details className="rounded-lg border text-sm">
    <summary className="cursor-pointer px-3 py-2 font-semibold text-teal-900">科目別明細・販管費の内訳</summary>
   <div className="overflow-hidden rounded-xl border"><table className="w-full text-xs tabular-nums sm:text-sm">
    <thead className="bg-slate-100"><tr><th className="p-2 text-left">科目</th><th className="p-2 text-right">内訳（円）</th><th className="p-2 text-right">金額（円）</th></tr></thead>
    <tbody>{pl.rows.filter(r=>expand||(r.kind!=='expense'&&r.label!=='速報調整・販管費')).map((r,i)=>{
     const detail=['detail','expense','adjust'].includes(r.kind);
     const cell='whitespace-nowrap px-2 py-1.5 text-right '+((r.value??0)<0?'text-red-700':'');
     const expenses=r.label==='販売費及び一般管理費';
     return <Fragment key={i}><tr className={'border-t '+(r.kind==='profit'?'bg-teal-50 font-bold text-teal-950':r.kind==='section'?'bg-slate-50 font-semibold':r.kind==='adjust'?'bg-amber-50 text-amber-900':'')}>
      <th scope="row" className={'py-1.5 pr-1 text-left '+(detail?'pl-4 font-normal sm:pl-7':'pl-2')}>{expenses&&(pl.full||evidence)?<button aria-expanded={expand} onClick={()=>toggle(!expand)}>{expand?'▾':'▸'} {r.label}</button>:r.label}</th>
      <td className={cell}>{detail?number(r.value):''}</td><td className={cell}>{detail?'':number(r.value)}</td>
     </tr>
     {expand&&expenses&&evidence&&<tr><td colSpan={3} className="bg-amber-50/50 p-3"><FlashReport key={evidence.month} report={evidence}/></td></tr>}
     </Fragment>;
    })}</tbody></table></div>
   <p className="text-xs text-slate-500">控除項目はマイナス表示。{pl.flash?'速報は対象月のみ差し替え。営業外損益・特別損益・税額は帳簿のままです。':''}{!pl.full&&!pl.confirmed?'明細未取得または合計不一致のため、帳簿の集計値のみ表示しています。':''}</p>
   {prior&&<details><summary className="cursor-pointer text-sm">前月比較（{prior.start} 〜 {prior.end}）</summary>{kpi(pl).map(([label,val],i)=><div key={label} className="grid grid-cols-3 border-b py-1 text-right text-sm"><span className="text-left">{label}</span><span>前月 {kpi(prior)[i][1].toLocaleString('ja-JP')}</span><span>当月 {val.toLocaleString('ja-JP')}</span></div>)}</details>}
   </details>
   {comparisons.length>0&&<details className="rounded-lg border bg-white text-sm">
    <summary className="cursor-pointer px-3 py-2 font-semibold text-teal-900">月別KPI一覧（単月）</summary>
    <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-right text-xs tabular-nums sm:text-sm">
     <thead><tr className="bg-slate-100"><th className="sticky left-0 bg-slate-100 p-2 text-left">項目（円）</th>{comparisons.map(x=><th className="p-2" key={x.start}>{x.start.slice(0,7)}{x.flash?' 速報':x.partial?' 途中':''}</th>)}</tr></thead>
     <tbody>{kpi(pl).map(([label],i)=><tr key={label} className="border-t"><th className="sticky left-0 bg-white p-2 text-left">{label}</th>{comparisons.map(x=>{
      const n=kpi(x)[i][1];
      return <td key={x.start} className={'p-2 '+(x.flash?'bg-amber-50 ':'')+(String(n).startsWith('-')?'text-red-700':'')}>{n.toLocaleString('ja-JP')}</td>;
     })}</tr>)}</tbody>
    </table></div>
   </details>}
  </>}
  {pl&&<ProfitPanel s={s} ds={details} m={m} single={monthly} f={f}/>}
  <PLCharts history={historyRows} snapshot={s} selected={m} forecast={f}
   choose={x=>{pick(x);setSingle(true);if(x!==f?.month)show('');}}
  />
 </section>;
}
