'use client';
import { useEffect, useState } from 'react';
import { calculateGoals, emptyGoals, goalFields, goalLabels, goalUnits, parseGoalNumber, type GoalField, type MonthlyGoals } from '@/lib/inventory/monthlyGoals';
export function MonthlySalesGoals(props: { month: string; canManage: boolean }) { return <GoalForm key={props.month} {...props}/>; }
function GoalForm({ month, canManage }: { month: string; canManage: boolean }) {
  const [goals, setGoals] = useState(emptyGoals), [revision, setRevision] = useState(0);
  const [raw, setRaw] = useState<Record<GoalField,string>>({ sales:'', costRate:'', months:'', inventory:'' });
  const [ready, setReady] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [retry, setRetry] = useState(0), [allowed,setAllowed]=useState(false);
  const result = calculateGoals(goals);
  useEffect(() => {
    let active = true; setReady(false); setMessage('');
    void fetch('/api/mobile/sales/goals?month=' + month, { cache:'no-store' }).then(async r => { const value = await r.json(); if (!r.ok) throw Error(value.error); return value; }).then(value => {
      if (!active) return;
      const next: MonthlyGoals = value.goals ?? emptyGoals(); setGoals(next); setRevision(value.revision); setAllowed(value.canManage);
      setRaw(Object.fromEntries(goalFields.map(k=>[k,next.inputs[k]===null?'':String(next.inputs[k])])) as Record<GoalField,string>); setReady(true);
      setMessage(value.goals ? '保存済みの目標です。' : 'この月の目標は未設定です。');
    }).catch(() => { if (active) setMessage('目標を読み込めませんでした。再読込してください。'); });
    return () => { active = false; };
  }, [month,retry]);
  const changeDerived = (field: GoalField) => {
    const values = result.values; const next = { ...values, [field]:null };
    setGoals({derived:field,inputs:next}); setRaw(Object.fromEntries(goalFields.map(k=>[k,next[k]===null?'':String(next[k])])) as Record<GoalField,string>); setMessage('未保存の変更があります。');
  };
  async function save() {
    setBusy(true); setMessage('保存中…');
    try {
      const response = await fetch('/api/mobile/sales/goals', { method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify({month,expectedRevision:revision,goals}) });
      const value = await response.json();
      if (!response.ok) { setReady(false); throw Error(value.error); }
      setRevision(value.revision); setMessage('保存しました。PC・iPhoneで共有されます。');
    } catch (error) { setReady(false); setMessage(error instanceof Error?error.message:'保存結果を確認できません。再読込して確認してください。'); }
    finally { setBusy(false); }
  }
  return <section className="rounded-xl border border-gray-200 bg-white p-4" aria-label="今月の目標設定">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-bold">今月の目標設定 <span className="font-normal text-gray-500">{month}</span></h2><button type="button" className="text-sm text-blue-700" disabled={busy} onClick={()=>setRetry(n=>n+1)}>再読込</button></div>
    <p className="mt-2 text-xs text-gray-500">3項目を入力すると、残りの1項目を自動計算します。適正在庫 = 月商 × 原価率 × 在庫回転月数</p>
    <label className="mt-3 block text-xs">自動計算する項目<select className="ml-2 rounded border p-2" aria-label="自動計算する項目" value={goals.derived} disabled={!ready||busy||!allowed||!canManage} onChange={e=>changeDerived(e.target.value as GoalField)}>{goalFields.map(k=><option key={k} value={k}>{goalLabels[k]}</option>)}</select></label>
    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{goalFields.map(k=><label key={k} className="text-xs font-medium">{goalLabels[k]}（{goalUnits[k]}）{k===goals.derived?<output className="mt-1 block rounded bg-blue-50 p-3 text-base font-bold" aria-live="polite">{result.values[k]===null?'—':result.values[k]!.toLocaleString('ja-JP',{maximumFractionDigits:2})}<span className="ml-2 text-xs font-normal">自動計算</span></output>:<input aria-label={goalLabels[k]} className="mt-1 block w-full rounded border p-3 text-base" type="text" inputMode="decimal" value={raw[k]} disabled={!ready||busy||!allowed||!canManage} placeholder="未入力" onChange={e=>{const text=e.target.value;setRaw(prev=>({...prev,[k]:text}));setGoals(prev=>({...prev,inputs:{...prev.inputs,[k]:parseGoalNumber(text)}}));setMessage('未保存の変更があります。');}}/>}</label>)}</div>
    {ready&&result.error&&<p className="mt-2 text-xs text-amber-800">{result.error}</p>}
    <div className="mt-3 flex flex-wrap items-center gap-3">{canManage&&<button type="button" className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-40" disabled={!ready||busy||!allowed||!!result.error} onClick={()=>void save()}>この月の目標を保存</button>}<p className="text-xs text-gray-600" role="status">{message}</p></div>
  </section>;
}
