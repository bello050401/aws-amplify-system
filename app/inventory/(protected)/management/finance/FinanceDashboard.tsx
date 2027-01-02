'use client';
import {PlanProvider} from './PlanUI';
import {CashPanel} from './CashPanel';
import {MonthlyPL} from './MonthlyPL';
import {MonthlyBS} from './MonthlyBS';
import {useEffect,useRef,useState} from 'react';
import {bankTotal,bankTrend,parseSnapshot,type FinanceSnapshot,type FinanceView} from '@/lib/finance/model';
import {equityTrend,equityBasisLabel,bankSegments,statementMonths,statementMonth,referenceKpiRows} from '@/lib/finance/presentation';
const yen=(v:number)=>new Intl.NumberFormat('ja-JP',{style:'currency',currency:'JPY',maximumFractionDigits:0}).format(v);
const box='rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4 md:p-6';
function BankChart({snapshot}:{snapshot:FinanceSnapshot}){
 const scroll=useRef<HTMLDivElement>(null),points=bankTrend(snapshot),known=points.flatMap(p=>p.balance===null?[]:[p.balance]);
 const lo=Math.min(0,...known),hi=Math.max(1,...known),column=104,width=points.length*column,x=(i:number)=>i*column+column/2,y=(v:number)=>155-(v-lo)/(hi-lo)*130;
 useEffect(()=>{if(scroll.current)scroll.current.scrollLeft=scroll.current.scrollWidth;},[snapshot]);
 return <div ref={scroll} className="mt-5 overflow-x-auto" aria-label="銀行残高の推移。横にスクロールして各月を確認できます。"><div style={{width}}>
  <svg width={width} height={180} role="img" aria-label="取得済みの銀行残高を折れ線で表示。未取得の月では線を分断しています。">
   <line x1={0} x2={width} y1={y(0)} y2={y(0)} stroke="#cbd5e1"/>
   {bankSegments(points).filter(segment=>segment.length>1).map(segment=><polyline key={segment[0].date} points={segment.map(p=>`${x(p.index)},${y(p.balance)}`).join(' ')} fill="none" stroke="#0f766e" strokeWidth={3}/>)}
   {points.map((p,i)=>p.balance===null?null:<circle key={p.date} cx={x(i)} cy={y(p.balance)} r={5} fill={p.current?'#f97316':'#0f766e'}/>)}
  </svg>
  <div className="flex">{points.map(p=><div key={p.date} style={{width:column}} className="space-y-1 text-center"><p className="text-xs text-slate-500">{p.date}</p><p className="text-xs tabular-nums">{p.balance===null?'未取得':yen(p.balance)}</p><p className="text-xs text-slate-500">{p.current?'基準日時点':'月末'}</p></div>)}</div>
 </div></div>;
}

function EquityChart({points}:{points:ReturnType<typeof equityTrend>}){
 const known=points.flatMap(point=>point.equity===null?[]:[point.equity]);
 if(!points.length)return <p className="mt-3 text-sm text-slate-500">設立日・確定決算資料は未登録です。</p>;
 const lo=Math.min(0,...known),hi=Math.max(1,...known),column=124,width=points.length*column,x=(i:number)=>i*column+column/2,y=(v:number)=>155-(v-lo)/(hi-lo)*130;
 const segments=bankSegments(points.map(point=>({date:point.date,balance:point.basis==='inferred'?null:point.equity,current:false})));
 return <><p className="mt-3 text-xs leading-6 text-slate-500">橙色は速報予測、青緑色は帳簿の値です。経理の締め確認後、速報を月末BSの実績に切り替えます。</p><div className="mt-4 overflow-x-auto" aria-label="設立からの純資産推移。横にスクロールできます。"><div style={{width}}><svg width={width} height={180} role="img" aria-label="純資産の推移。速報予測は橙色、設立時の推定は白抜き。"><line x1={0} x2={width} y1={y(0)} y2={y(0)} stroke="#cbd5e1"/>{segments.filter(segment=>segment.length>1).map(segment=><polyline key={segment[0].date} points={segment.map(point=>x(point.index)+','+y(point.balance)).join(' ')} fill="none" stroke="#0f766e" strokeWidth={3}/>)}{points.map((point,index)=>point.equity===null?null:<circle key={point.date+point.basis} cx={x(index)} cy={y(point.equity)} r={point.basis==='inferred'?6:5} fill={point.basis==='forecast'?'#d97706':point.basis==='inferred'?'#fff7ed':'#0f766e'} stroke={point.basis==='forecast'?'#92400e':point.basis==='inferred'?'#c2410c':'#0f766e'} strokeWidth={2}/>)}</svg><div className="flex">{points.map(point=><div key={point.date+point.basis} style={{width:column}} className="space-y-1 px-1 text-center text-xs"><p>{point.date}</p><p className="font-bold tabular-nums">{point.equity===null?'未取得':yen(point.equity)}</p><p className="text-slate-500">{equityBasisLabel[point.basis]}</p></div>)}</div></div></div><details className="mt-4 text-sm"><summary className="cursor-pointer py-2">純資産の金額・出典</summary><div className="mt-2 space-y-3">{points.map(point=><div key={point.date+point.basis} className="border-t pt-3 text-xs leading-6"><p>{point.date} · {point.equity===null?'未取得':yen(point.equity)} · {equityBasisLabel[point.basis]}</p><p className="break-words">出典：{point.source}</p>{point.note&&<p>{point.note}</p>}</div>)}</div></details></>;
}



function Values({rows}:{rows:{label:string,value:number|undefined}[]}){
 return <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{rows.map(row=><div key={row.label} className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-slate-500">{row.label}</dt><dd className="mt-1 font-bold tabular-nums">{row.value===undefined?'未取得':yen(row.value)}</dd></div>)}</dl>;
}
const entityLabel={individual:'個人事業',incorporation:'設立月（帰属未確定）',corporate:'法人管理表'};
export function FinanceDashboard({initial,initialFlash}:{initial:FinanceView|null;initialFlash?:string}){
 const requested=initial?.flashes?.find(f=>!f.final&&f.month===initialFlash&&initial.record?.snapshot.ledger?.months.some(x=>x.month===f.month))?.month??'';
 const [single,setSingle]=useState(!!requested);
 const [tab,setTab]=useState('pl'),[preview,setPreview]=useState(requested);
 const [view,setView]=useState(initial),[selection,setSelection]=useState(requested),[candidate,setCandidate]=useState<FinanceSnapshot|null>(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false);
 const s=view?.record?.snapshot,months=s?.ledger?.months.slice().sort((a,b)=>a.month.localeCompare(b.month))??[];
 const availableMonths=s?statementMonths(s):[];
 const chosen=selection||months.at(-1)?.month||availableMonths.at(-1)||'',statement=s&&chosen?statementMonth(s,chosen):null,bs=statement?.balanceSheet;

 const reference=statement?.reference;
 const referenceCard=reference&&s?.managementKpis&&<details key={chosen} className="rounded-xl border border-amber-200 bg-amber-50 p-4"><summary className="cursor-pointer font-bold">参考・管理表 · {chosen} · {entityLabel[reference.entity]}</summary><div className="mt-4 space-y-3"><p className="text-xs leading-6 text-slate-600">管理表の計算値を円単位に丸めて表示します。元の値は保持します。会計上の粗利・純利益とは異なります。個人事業と法人の数値を混在させず、期中累計には含めません。</p><Values rows={referenceKpiRows(reference)}/>{reference.note&&<p className="text-xs">{reference.note}</p>}<p className="break-words text-xs text-slate-600">出典：<a href={s.managementKpis.source.url} className="underline" target="_blank" rel="noreferrer">{s.managementKpis.source.label}</a> · {s.managementKpis.source.sheet}<br/>確認日時：{s.managementKpis.source.observedAt}</p></div></details>;
 async function reload(){setBusy(true);try{const r=await fetch('/api/inventory/finance',{cache:'no-store'});if(!r.ok)throw Error();setView(await r.json());setUncertain(false);setMessage('保存済みの内容を再取得しました。');}catch{setMessage('再取得できませんでした。保存を再試行せず、接続を確認してください。');}finally{setBusy(false);}}
 async function save(){if(!candidate||!view||uncertain)return;setBusy(true);setUncertain(true);try{const r=await fetch('/api/inventory/finance',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expectedVersion:view.version,snapshot:candidate})});const result=await r.json();if(!r.ok){if([400,401,403,409,413,415,422].includes(r.status))setUncertain(false);throw Error(result.message||'保存結果を確認できません。保存済みの内容を再取得してください。');}if(!result.record||typeof result.version!=='string'||result.record.version!==result.version)throw Error('保存結果を確認できません。保存済みの内容を再取得してください。');setView(result);await reload();setCandidate(null);setUncertain(false);setMessage('出典付き会計データを保存しました。');}catch(e){setMessage(e instanceof SyntaxError||e instanceof TypeError?'保存結果を確認できません。保存済みの内容を再取得してください。':e instanceof Error?e.message:'保存結果を確認できません。再取得してください。');}finally{setBusy(false);}}
 return <PlanProvider><div className="mx-auto mt-3 min-w-0 max-w-[1440px] space-y-4 text-slate-900 max-sm:[&_input]:min-h-11 max-sm:[&_input]:text-base max-sm:[&_select]:text-base max-sm:[&_select]:min-h-11 max-sm:[&_select]:max-w-full max-sm:[&_button]:min-h-11 max-sm:[&_summary]:min-h-11">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <nav aria-label="会計の表示" className="grid w-full grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 sm:w-auto">
    {[['pl','損益計算書'],['bs','貸借対照表'],['bank','銀行残高']].map(([key,label])=>
     <button type="button" key={key} onClick={()=>setTab(key)} aria-pressed={tab===key}
      className={'rounded-lg px-2 py-2 text-sm font-bold sm:px-6 '+(tab===key?'bg-white text-teal-900 shadow-sm':'text-slate-600')}>{label}</button>)}
   </nav>
   <div className="flex items-center gap-3 text-xs text-slate-600">
    {s&&(tab==='bank'?'銀行 '+s.asOf:'MF帳簿 '+(s.ledger?.asOf??'未取得'))}
    <button className="rounded-lg border bg-white px-3 py-2" disabled={busy} onClick={reload} title="取込済みの最新データを表示">{busy?'読込中':'更新'}</button>
   </div>
  </div>
  {message&&<p className="break-words text-sm" role="status">{message}</p>}
 {!view&&<p role="alert" className={box}>データを取得できませんでした。銀行残高が0円という意味ではありません。</p>}{view&&!s&&<p className={box}>会計データは未取込です。出典を確認したスナップショットを下から取り込んでください。</p>}
  {s&&<>
   {view?.flashUnavailable&&tab!=='bank'&&<p>月次速報を取得できませんでした。</p>}
   {tab==='pl'&&<div className={box}>
    <MonthlyPL historyRows={view?.kpiHistory} single={single} setSingle={setSingle} preview={preview} show={setPreview} pick={setSelection} snapshot={s} month={chosen} details={view?.plDetails??[]} reports={view?.flashes??[]}/>
   </div>}
   {tab==='bs'&&<div className="space-y-4">
    <section className={box}><MonthlyBS preview={preview} setPreview={setPreview} select={setSelection} reports={view?.flashes??[]} ledger={months} month={chosen} summary={bs??undefined} closings={view?.supplement?.closings??[]}/></section>
 <CashPanel s={s} closings={view?.supplement?.closings??[]} month={chosen} warning={view?.supplement?.warning} preview={preview}/>
 <section className={box}><h3 className="font-bold">設立からの純資産推移</h3><EquityChart points={equityTrend(s,view?.flashes,view?.supplement?.closings)}/></section>
   </div>}
   {tab==='bank'&&<div className="space-y-4">
 <section className={box}><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-bold">銀行の実残高</h3>{view?.supplement?.warning&&<p className="mt-2 max-w-md rounded bg-amber-50 p-2 text-sm text-amber-900">{view.supplement.warning}</p>}<p className="mt-2 text-3xl font-bold text-teal-800">{yen(bankTotal(s))}</p><p className="mt-1 text-sm">{s.asOf} 時点・{s.bankAccounts.length}口座</p></div><details className="max-w-md break-words text-xs leading-6 text-slate-500"><summary className="cursor-pointer">取得日時・出典</summary><a className="underline" href={s.source.url} target="_blank" rel="noreferrer">{s.source.label}</a><br/>画面確認 {s.source.observedAt}<br/>銀行連携更新 {s.source.syncedAt??'不明（未確認）'}</details></div><div className="mt-4 grid gap-3 sm:grid-cols-2">{s.bankAccounts.map(a=><div key={a.id} className="rounded-xl bg-slate-50 p-3"><p className="text-sm text-slate-600">{a.label}</p><p className="font-bold">{yen(a.balance)}</p></div>)}</div></section>
 <section className={box}><h3 className="font-bold">直近12か月の銀行残高</h3><p className="mt-1 text-xs text-slate-500">過去11か月は月末の確認済み実残高。当月は {s.asOf} 時点です。</p><BankChart snapshot={s}/><details className="mt-4 text-sm"><summary className="cursor-pointer py-2">各月の金額・出典</summary><div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr><th className="p-2">基準日</th><th>実残高</th><th>出典</th></tr></thead><tbody>{bankTrend(s).map(p=><tr key={p.date} className="border-t"><td className="p-2 whitespace-nowrap">{p.date}{p.current?'（当月時点）':''}</td><td className="whitespace-nowrap pr-3">{p.balance===null?'未取得':yen(p.balance)}</td><td>{p.current?s.source.label:s.bankMonthEnds.find(m=>m.date===p.date)?.source??'資料未取得'}</td></tr>)}</tbody></table></div></details></section>
   </div>}
  </>}
  <details className="border-t px-1 py-3 text-sm text-slate-600">
   <summary className="cursor-pointer font-semibold">過去の資料・データ管理</summary>
   <p className="mt-3 text-xs">毎日9時・21時に取得予定。停止時は前回の取得値を表示します。銀行残高と帳簿残高は別の数値です。</p>
   {s&&view&&<>
 <details className="py-3"><summary className="cursor-pointer">会計帳簿の12か月推移</summary><div className="mt-3 overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr>{['月','売上高','月次純利益','資産','負債','純資産'].map(t=><th key={t} className="whitespace-nowrap p-2">{t}</th>)}</tr></thead><tbody>{bankTrend(s).map(p=>{const m=p.date.slice(0,7),l=months.find(t=>t.month===m),b=s.ledger?.balanceSheets.find(t=>t.month===m);return <tr key={m} className="border-t"><td className="whitespace-nowrap p-2">{m}{p.current?'（途中）':''}</td>{[l?.revenue,l?.netIncome,b?.assets,b?.liabilities,b?.equity].map((v,i)=><td key={i} className="whitespace-nowrap p-2">{v===undefined?'未取得':yen(v)}</td>)}</tr>;})}</tbody></table></div></details><p className="text-xs text-slate-500">取込日時 {view.record?.importedAt} · 履歴ID {view.version}</p>
   <div className="my-3"><label>過去の管理表 <select className="rounded border p-1" value={chosen} onChange={e=>{setSelection(e.target.value);setPreview('');}}>{availableMonths.map(m=><option key={m}>{m}</option>)}</select></label></div>
   {referenceCard}
   </>}
 <details className="py-3"><summary className="cursor-pointer">管理者用データ取込</summary><p className="my-2 text-sm text-slate-500">管理者専用JSONを選択し、日付と内容を確認して保存します。銀行口座と帳簿の出典をそれぞれ記録してください。</p><input aria-label="会計スナップショットJSON" type="file" accept="application/json,.json" disabled={busy||uncertain} onChange={async e=>{setCandidate(null);const file=e.target.files?.[0];if(!file)return;try{if(file.size>262144)throw Error();setCandidate(parseSnapshot(JSON.parse(await file.text())));setMessage('ファイルを確認しました。以下の内容で保存できます。');}catch{setMessage('形式・日付・金額・貸借一致を確認してください。取込ファイルが正しくありません。');}}}/>{candidate&&<div className="mt-4 rounded bg-slate-50 p-4 text-sm"><p>基準日 {candidate.asOf} · {candidate.source.label}</p><p>銀行 {candidate.bankAccounts.length}口座 / {yen(bankTotal(candidate))} · 損益 {candidate.ledger?.months.length??0}か月 · BS {candidate.ledger?.balanceSheets.length??0}か月 · 確定決算 {candidate.fiscalStatements?.length??0}期</p><button className="mt-3 rounded bg-slate-900 px-4 py-3 text-white disabled:opacity-40" disabled={busy||!view||uncertain} onClick={()=>void save()}>確認した内容を保存</button></div>}<button className="mt-4 rounded border px-4 py-2 text-sm disabled:opacity-40" disabled={busy} onClick={()=>void reload()}>保存済みの内容を再取得</button></details>
  </details>
 </div></PlanProvider>;
}
