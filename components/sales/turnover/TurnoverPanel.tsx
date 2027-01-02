'use client';
import {useState} from 'react';
import {useMonthly,type LoadMonth} from '@/lib/inventory/turnover/useMonthly';
import {metrics,distribution,fmt,money,pct,period,type Metric,type Report} from '@/lib/inventory/turnover/monthly';

const read:LoadMonth=async(month,signal)=>{
 const response=await fetch('/api/inventory/turnover/data?month='+month,{cache:'no-store',signal});
 if(!response.ok)throw Error();
 return response.json();
};
const card='rounded-2xl border border-slate-200 bg-white p-4 sm:p-5';
const button=(active:boolean)=>'rounded-lg px-2 py-2 text-sm font-semibold disabled:opacity-30 '+(active?'bg-teal-900 text-white':'text-slate-600 enabled:hover:bg-slate-100');
export function TurnoverPanel({today,load=read}:{today:string;load?:LoadMonth}){
 const m=useMonthly(load,today.slice(0,7));
 return <section className="mx-auto mt-4 max-w-[1440px] space-y-4 pb-10 text-slate-900 tabular-nums">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <h2 className="text-lg font-bold">在庫回転・収益分析</h2>
   <select aria-label="表示年" value={m.year} onChange={e=>m.switchYear(e.target.value)} className="rounded-lg border bg-white px-3 py-2 text-sm font-semibold">{m.years.map(y=><option key={y} value={y}>{y}年</option>)}</select>
  </div>
  <div className="flex flex-wrap items-center justify-between gap-2">
   <button className={button(m.month===m.current&&!m.flash)+' border'} aria-pressed={m.month===m.current&&!m.flash} onClick={()=>m.select(m.current)}>今月の販売速報</button>
   <div className="ml-auto flex flex-wrap items-center gap-2">
    {m.saved===undefined&&!m.failed&&<span className="text-xs text-slate-500">月末速報を確認中…</span>}
    {m.saved?.map(f=><button key={f.month} aria-pressed={m.flash===f} className={'rounded-lg border border-amber-300 px-3 py-2 text-sm font-bold '+(m.flash===f?'bg-amber-800 text-white':'bg-amber-50 text-amber-950')} onClick={()=>m.toggle(f.month)}>{f.date.slice(m.saved?.length===1?5:0).replaceAll('-','/')} 速報予測</button>)}
    {m.saved===null&&<button className="text-xs text-amber-800" onClick={m.retry}>月末速報の取得に失敗・再読み込み</button>}
    {m.saved?.length===0&&<span className="text-xs text-slate-500">未確定の月末速報なし</span>}
   </div>
  </div>
  <div role="group" aria-label="集計月"  className="grid grid-cols-6 gap-1 rounded-xl border bg-white p-1 sm:grid-cols-12">
   {m.months.map((v,i)=><button key={v} disabled={v<m.first||v>m.current} aria-pressed={m.month===v} className={button(m.month===v)+' whitespace-nowrap !px-0'} onClick={()=>m.select(v)}>{i+1}月</button>)}
  </div>
  {m.failed?<div role="alert" className={card}>集計を取得できませんでした。<button className={button(true)} onClick={m.retry}>再読み込み</button></div>:!m.data?<div role="status" className={card}>{m.month.replace('-','年')}月を集計中…</div>:<>
   {m.flash&&<section className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:p-5" aria-live="polite">
    <div className="flex flex-wrap items-center justify-between gap-2">
     <h3 className="font-bold text-amber-950">{m.flash.month.replace('-','年')}月の営業利益速報（未確定）</h3>
     <a className="text-sm font-semibold text-teal-900 underline" href={'/inventory/management/finance?flash='+m.flash.month}>会計で単月PLを見る →</a>
    </div>
    <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
     <span className="text-sm">中心値　<strong className="text-2xl">{money(m.flash.profit)}</strong></span>
     <span className="text-sm">予測範囲　{money(m.flash.min)} 〜 {money(m.flash.max)}</span>
    </div>
    <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
     {Object.entries({'売上高':m.flash.revenue,'粗利':m.flash.gross,'販管費':m.flash.expenses}).map(([k,v])=><div key={k} className="flex flex-wrap justify-between gap-1 rounded-lg bg-white/80 px-3 py-2">{k}<strong>{money(v)}</strong></div>)}
    </div>
    <p className="text-xs text-amber-950">保存済みの単月予測です。下の回転期間とカテゴリ別内訳は販売明細の実績です。</p>
   </section>}
   <Overview data={m.data}/>
   <Breakdown key={m.month+m.metric} data={m.data} metric={m.metric} change={m.change}/>
  </>}
 </section>;
}

function Overview({data:d}:{data:Report}){
 const t=d.totals;
 const estimated=d.opening?.estimated||d.closing?.estimated;
 return <div className={card}>
  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
   <h3 className="font-bold">{d.month.replace('-','年')}月の在庫回転期間</h3>
   <span className="text-xs text-slate-500">{d.current===d.month?d.day+'日までのペース ・ ':''}{estimated?'推計在庫を含む ・ ':''}平均在庫原価　{d.average===null?'—':money(Math.round(d.average))}</span>
  </div>
  <div className="grid grid-cols-2 gap-2 sm:gap-4">
   {([['原価基準',d.costMonths,'売上原価',t.cost],['売上基準',d.salesMonths,'売上高',t.sales]] as const).map(([name,v,label,n],i)=>
    <div key={name} className={'rounded-xl p-3 sm:p-5 '+(i?'bg-blue-50 text-blue-900':'bg-teal-50 text-teal-900')}>
     <div className="text-sm font-semibold">{name}</div>
     <div className="my-2 text-2xl font-bold sm:text-3xl">{period(v)}{v!==null&&<span className="ml-1 text-sm">か月</span>}</div>
     <div className="flex flex-wrap items-center justify-between gap-1 text-xs"><span>{label}</span><strong className="sm:text-sm">{money(n)}</strong></div>
    </div>)}
  </div>
  {(d.average===null||d.costMonths===null||d.salesMonths===null)&&<p className="mt-3 text-sm text-amber-800">{d.average===null?'月初または月末の在庫原価が未取得です。':'平均在庫または分母がゼロ以下の期間は「—」で表示します。'}</p>}
  {(d.different||t.missingCost+t.missingSales>0)&&<p className="mt-3 text-xs text-amber-800">{d.different?'販売明細を使用。保存済みの売上集計と未一致または未集計です。 ':''}{t.missingCost+t.missingSales>0&&([t.missingCost?'原価未入力 '+t.missingCost+'件':'',t.missingSales?'売上未入力 '+t.missingSales+'件':''].filter(Boolean).join('・')+'を0円として集計しています。')}</p>}
  <details className="mt-3 text-xs leading-6 text-slate-600"><summary className="cursor-pointer">在庫の内訳・計算方法</summary>
   月初 {d.opening?money(d.opening.total):'未取得'} ／ {d.current===d.month?'現在':'月末'} {d.closing?money(d.closing.total):'未取得'}<br/>
   月初と月末の在庫原価の平均 ÷（売上原価または売上高）。当月は経過日数 ÷ 月の日数を掛けて月換算します。販売終了日で集計し、粗利は売上高から販売商品の取得原価を引いた額です。
  </details>
 </div>;
}

function Breakdown({data,metric,change}:{data:Report;metric:Metric;change:(m:Metric)=>void}){
 const [focus,setFocus]=useState('');
 const {rows,positive,negative,peak}=distribution(data,metric);
 const t=data.totals,active=rows.find(r=>r.key===focus);
 const format=(v:number)=>metric==='count'?fmt(v)+'点':money(v);
 let start=0;
 const parts=rows.filter(r=>r[metric]>0).map(r=>{
  const from=start;start+=r[metric]*100/positive;
  return r.color+' '+from+'% '+start+'%';
 });
 return <div className={card}>
  <div className="flex flex-wrap items-center justify-between gap-3">
   <h3 className="font-bold">販売商品のカテゴリ別内訳</h3>
   <div className="grid grid-cols-3 rounded-xl bg-slate-100 p-1">{(Object.keys(metrics) as Metric[]).map(k=><button key={k} className={button(k===metric)} aria-pressed={metric===k} onClick={()=>change(k)}>{metrics[k]}</button>)}</div>
  </div>
  {!rows.length?<p className="py-8 text-center text-sm text-slate-500">この月の販売実績はありません。</p>:<>
   <div className="mt-4 grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-4 sm:p-4 grid-cols-2">
    {Object.entries({'販売点数':fmt(t.count)+'点','売上高':money(t.sales),'粗利':money(t.profit),'粗利率':pct(t.profit,t.sales)}).map(([k,v])=><div key={k}><div className="text-xs text-slate-500">{k}</div><strong className="sm:text-lg">{v}</strong></div>)}
   </div>
   <div className="mt-4 grid items-start gap-5 lg:grid-cols-[minmax(210px,29%)_1fr]">
    <div className="mx-auto w-full max-w-[244px] pt-2 lg:sticky lg:top-4">
     <div role="img" aria-label={metrics[metric]+'の構成比'} className="grid aspect-square place-items-center rounded-full" style={{background:positive?'conic-gradient('+parts.join(',')+')':'#e2e8f0'}}>
      <div className="flex aspect-square w-[74%] flex-col items-center justify-center rounded-full bg-white text-center">
       <div className="text-xs text-slate-600">{active?.label??(negative?'プラス分の合計':metrics[metric])}</div>
       <strong className="my-1 text-xl">{format(active?active[metric]:positive)}</strong>
       <span className="text-xs text-slate-500">{active?active[metric]<0?'構成比対象外':pct(active[metric],positive):rows.length+'カテゴリ'}</span>
      </div>
     </div>
     {negative&&<p className="mt-3 text-xs text-slate-600">円グラフはプラス分の構成比。マイナス分は赤で表示します。</p>}
    </div>
    <div onMouseLeave={()=>setFocus('')}>
     <div className="hidden grid-cols-[2fr_0.7fr_1.2fr_1.2fr_0.8fr] px-2 pb-2 text-right text-xs text-slate-500 sm:grid">{['カテゴリ','点数','売上高','粗利','粗利率'].map((h,i)=><span key={h} className={i?'':'text-left'}>{h}</span>)}</div>
     {rows.map(r=><button key={r.key} className={'block w-full rounded-lg border-t border-slate-100 px-2 py-3 text-right text-sm hover:bg-slate-50 '+(r===active?'bg-slate-50':'')} onMouseEnter={()=>setFocus(r.key)} onFocus={()=>setFocus(r.key)} onBlur={()=>setFocus('')} onClick={()=>setFocus(r.key)}>
      <span className="grid grid-cols-2 items-center gap-y-1 sm:grid-cols-[2fr_0.7fr_1.2fr_1.2fr_0.8fr]">
       <span className="flex items-center gap-2 text-left font-medium"><i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{background:r.color}}/>{r.label}</span>
       <span className={metric==='count'?'font-bold':''}>{r.count}点</span>
       <span className={'text-left sm:text-right '+(metric==='sales'?'font-bold':'')}><small className="sm:hidden">売上 </small>{money(r.sales)}</span>
       <span className={(r.profit<0?'text-red-700 ':'')+(metric==='profit'?'font-bold':'')}><small className="sm:hidden">粗利 </small>{money(r.profit)}</span>
       <span className="hidden text-slate-600 sm:block">{pct(r.profit,r.sales)}</span>
      </span>
      <span className="mt-1 flex items-center gap-2 text-xs text-slate-500"><span className="sm:hidden">粗利率 {pct(r.profit,r.sales)}</span><span className="h-1.5 flex-1 rounded-full bg-slate-100"><span className="block h-full rounded-full" style={{width:Math.abs(r[metric])*100/peak+'%',background:r[metric]<0?'#b91c1c':r.color}}/></span>{r[metric]<0?'赤字・返品':pct(r[metric],positive)}</span>
     </button>)}
    </div>
   </div>
   <p className="mt-3 text-xs text-slate-500">販売点数は売上画面と同じく販売明細1件を1点として集計。{data.fallback?'商品名から分類しています。':'分類のない商品は商品名から判定しています。'}</p>
  </>}
 </div>;
}
