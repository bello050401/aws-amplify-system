"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {referenceMarkdownPrices,markdownSortOptions,sortMarkdownRows,type MarkdownSort} from "@/lib/listing/markdown";
import {MARKDOWN_YAHOO_TERMS,MARKDOWN_YAHOO_GUIDELINES} from "@/lib/listing/markdownTerms";
import { discountedYahooPrice, parseMarkdownPrice, toggleMarkdownSelection,readSelectedMarkdownPublicPrices,selectedMarkdownPriceProgress } from "./markdownUi";

export type MarkdownChannelView = { channel: string; label: string; currentPrice: number | null; newPrice: number | null; difference: number | null; reason?: string;lastObservedPrice?:number;lastObservedAt?:string };
export type MarkdownRowView = { sourceSnapshotVersion?:string|null; source?:import('@/lib/listing/markdown').MarkdownRow; id: string; name: string; displayId: string; updatedAt: string | null; imageUrl: string | null; purchaseAmount: number | null; shipping: number | null; totalCost: number | null; sellingDays: number | null; yahooPrice: number | null; eligible: boolean; reason?: string; channels: MarkdownChannelView[] };
export type MarkdownViewData = { catalogStale?:boolean; checkedAt: string | null; snapshotVersion: string | null; canEdit: boolean; items: MarkdownRowView[]; unlinkedCount: number; ambiguousCount: number; unlinked?:{productId:string;title:string}[]; warnings: string[] };
export type MarkdownRequestView = { mutationId: string; snapshotVersion: string; termsAccepted:true; items: { id: string; expectedUpdatedAt: string | null; yahooPrice: number }[] };
export type MarkdownJobView = { id: string; status: string; terminal: boolean; items: { id: string; name?: string; channels: { channel: string; label: string; status: string; message?: string }[] }[] };
type PublicPrice=import('@/lib/listing/markdownPublic').PublicMarkdownPrice;
type Props = { requestPrices?:(rows:MarkdownRowView[])=>Promise<{requestedAt:string;items?:{id:string;requestedAt:string}[]}>; readPublicPrice?:(row:MarkdownRowView)=>Promise<PublicPrice>; initialData: MarkdownViewData | null; loadData: (refreshCatalog?:boolean) => Promise<MarkdownViewData>; plan: (row: MarkdownRowView, price: number) => { valid: boolean; reason?: string; channels: MarkdownChannelView[] }; submitData: (request: MarkdownRequestView) => Promise<{ jobId: string }>; getJob: (jobId: string) => Promise<MarkdownJobView>; listJobs:()=>Promise<MarkdownJobView[]> };
const button = "min-h-10 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40";
const primary = "min-h-11 rounded-lg bg-slate-900 px-5 py-3 text-sm font-bold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40";
const money = (value: number | null) => value === null ? "未確認" : `¥${value.toLocaleString("ja-JP")}`;
const statusText: Record<string, string> = { queued: "受付済み", pending: "待機中", running: "処理中", succeeded: "成功", success: "成功", failed: "失敗", unknown: "結果未確認", skipped: "対象外", completed: "処理終了", complete:"処理終了",attention:"要確認" };

function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const element = dialog.current; element?.showModal(); return () => element?.close(); }, []);
  return <dialog ref={dialog} onCancel={event => { event.preventDefault(); onClose(); }} aria-label={title} className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-4xl overflow-y-auto rounded-2xl bg-white p-4 text-slate-800 shadow-2xl backdrop:bg-slate-900/50 sm:p-6"><div className="mb-4 flex items-center justify-between gap-4"><h3 className="text-lg font-bold">{title}</h3><button type="button" className={button} onClick={onClose} aria-label="閉じる">閉じる</button></div>{children}</dialog>;
}

function MarkdownReferencePreview({row,observed}:{row:NonNullable<MarkdownRowView['source']>;observed?:PublicPrice}){
 const [current,setCurrent]=useState(''),[yahoo,setYahoo]=useState('');
 useEffect(()=>{setCurrent(observed?.price===null||observed?.price===undefined?'':String(observed.price));},[observed]);
 const result=referenceMarkdownPrices(row,yahoo,current);
 return <details className="mt-2 space-y-2 text-xs"><summary className="cursor-pointer text-blue-800">取得できた価格で参考試算（送信なし）</summary>
 {row.mercariPublicUrl&&<><a href={row.mercariPublicUrl} target="_blank" rel="noreferrer" className="block underline">メルカリShopsの公開商品ページ</a><label className="block">公開ページのメルカリ価格（円）<input className="block w-full rounded border p-2" inputMode="numeric" value={current} onChange={e=>setCurrent(e.target.value)}/></label></>}
 <label className="block">参考Yahoo価格（円）<input className="block w-full rounded border p-2" inputMode="numeric" value={yahoo} onChange={e=>setYahoo(e.target.value)}/></label>
 {observed&&<p>{observed.price===null?observed.reason:'取得した公開価格 ¥'+observed.price.toLocaleString('ja-JP')}</p>}
 <p>認証済み価格を優先し、未確認の販路は過去確認価格・入力した公開価格で参考試算します。未取得の販路は未確認のままです。この入力では価格を送信しません。</p>
 {result?<ul>{result.channels.filter(c=>row.channels[c.channel].active).map(c=><li key={c.channel}>{c.channel==='YAHOO'?'ヤフオク':c.channel==='MERCARI_SHOPS'?'メルカリShops':'BASE'} {money(c.currentPrice)} → {money(c.newPrice)} · {c.source}{c.checkedAt?' / '+new Date(c.checkedAt).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'}):''}</li>)}</ul>:yahoo&&<p>確認できたYahoo価格より低い、1円以上の整数を入力してください。</p>}
 <p>実際の変更には全対象販路の認証済み現在価格と、別途の変更確認・同意が必要です。</p></details>;
}

function ChannelPrices({channels,changing=false}:{channels:MarkdownChannelView[];changing?:boolean}) {
 return <div className="space-y-2">{channels.map(channel=><div key={channel.channel} className="text-xs"><div className="flex flex-wrap items-center justify-between gap-2"><span>{channel.label}</span><span>{money(channel.currentPrice)}{changing&&channel.reason!=='出品なし・変更対象外'&&<> → <strong>{money(channel.newPrice)}</strong></>}</span></div><p className="mt-1 text-right text-slate-500">{channel.currentPrice===null&&channel.lastObservedPrice!==undefined&&<>過去確認価格 {money(channel.lastObservedPrice)}{channel.lastObservedAt?"（"+new Date(channel.lastObservedAt).toLocaleString("ja-JP",{timeZone:"Asia/Tokyo"})+"）":""} · 現在価格は未確認<br/></>}{channel.channel==='YAHOO'?'価格の基準':'現在価格の差額 '+(channel.difference===null?'未確認':money(channel.difference))}</p>{channel.reason&&<p className="text-amber-800">{channel.reason}</p>}</div>)}</div>;
}

export function MarkdownTable({ initialData, loadData, plan, submitData, getJob, listJobs, readPublicPrice, requestPrices }: Props) {
  const [data, setData] = useState(initialData);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [publicRetryAt,setPublicRetryAt]=useState(0);
  useEffect(()=>{if(!publicRetryAt)return;const timer=setTimeout(()=>setPublicRetryAt(previous=>Date.now()>=previous?0:previous),Math.min(2147483647,Math.max(0,publicRetryAt-Date.now())));return()=>clearTimeout(timer);},[publicRetryAt]);
  const [publicPrices,setPublicPrices]=useState<Record<string,PublicPrice>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [sort,setSort]=useState<MarkdownSort>('default');
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(initialData ? "" : "一覧を取得できませんでした。再読込してください。");
  const [discount, setDiscount] = useState("");
  const [discountMode, setDiscountMode] = useState<"yen" | "percent">("yen");
  const [confirming, setConfirming] = useState(false);
  const [termsAccepted,setTermsAccepted]=useState(false);
  const [history,setHistory]=useState<MarkdownJobView[]>([]);
  useEffect(()=>{void listJobs().then(setHistory).catch(()=>setMessage("処理履歴を取得できませんでした。成功とは確認できていません。"));},[listJobs]);
  const [photo, setPhoto] = useState<MarkdownRowView | null>(null);
  const [request, setRequest] = useState<MarkdownRequestView | null>(null);
  const [job, setJob] = useState<MarkdownJobView | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [priceCheck,setPriceCheck]=useState<{items:{id:string;updatedAt:string|null;requestedAt?:string}[];requestedAt:string}|null>(null);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const flight = useRef(false);
  const statusFlight = useRef(false);
  const locked = busy || !!request || !!jobId;
  const editable = !!data?.canEdit && !!data.snapshotVersion && !locked;
  const rows = useMemo(() => sortMarkdownRows((data?.items ?? []).filter(row => `${row.name} ${row.displayId}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())),sort,row=>row.yahooPrice), [data,query,sort]);
  const visible = rows.slice(page * 50, (page + 1) * 50);
  const chosen = (data?.items ?? []).filter(row => selected.has(row.id));
  const plans = chosen.map(row => { const price = parseMarkdownPrice(drafts[row.id] ?? ""); return { row, price, result: price === null ? null : plan(row, price) }; });
  const validSelection = plans.length > 0 && plans.every(item => item.row.eligible && item.price !== null && item.result?.valid);
  const canSelect = (row:MarkdownRowView) => row.eligible || !!row.source?.priceReadEligible || !!row.source?.mercariPublicUrl;
  const selectable = visible.filter(canSelect);

  async function pollSelectedPrices(check:NonNullable<typeof priceCheck>){
    for(let attempt=0;attempt<45&&mounted.current;attempt++){
      if(attempt)await new Promise(resolve=>setTimeout(resolve,4000));
      if(!mounted.current)return;
      try{
        const next=await loadData();if(!mounted.current)return;setData(next);
        const progress=selectedMarkdownPriceProgress(next.items,check.items,check.requestedAt);
        if(progress.status==='ready'){setPriceCheck(null);setMessage('選択商品の全対象販路の現在価格を確認しました。変更Yahoo価格を入力して試算してください。価格変更はまだ実行していません。');return;}
        if(progress.status==='changed'){setSelected(new Set());setDrafts({});setPriceCheck(null);setMessage(progress.message!);return;}
        if(progress.status==='attention'){setPriceCheck(null);setMessage('価格確認が終了しました。一部の販路は実行不可です。'+progress.message+' 取得できた価格と参考試算は各商品の行で確認できます。');return;}
        setMessage('③ 選択商品の価格確認を待っています（'+progress.checked+'/'+progress.total+'件）。自動で結果を再確認しています。価格変更は実行しません。');
      }catch{if(mounted.current)setMessage('結果の取得に時間がかかっています。価格を再送せず、選択商品の結果を再確認しています。');}
    }
    if(mounted.current)setMessage('価格確認はまだ完了と確認できていません。「③ 価格確認の結果を再確認」で続きから確認してください。重複して価格確認を受付しません。');
  }
  async function checkSelectedResults(){
    if(!priceCheck||flight.current)return;flight.current=true;setBusy(true);
    try{await pollSelectedPrices(priceCheck);}finally{flight.current=false;if(mounted.current)setBusy(false);}
  }
  async function requestSelectedPrices(){
    const targets=chosen.filter(row=>row.source?.priceReadEligible);
    if(!editable||!requestPrices||flight.current||priceCheck||!targets.length)return;
    flight.current=true;setBusy(true);setMessage('② 選択した商品の紐付けを再照合して、現在価格の確認を受け付けています。');
    try{const receipt=await requestPrices(targets);if(!mounted.current)return;const check={items:targets.map(row=>({id:row.id,updatedAt:row.updatedAt,requestedAt:receipt.items?.find(item=>item.id===row.id)?.requestedAt??receipt.requestedAt})),requestedAt:receipt.requestedAt};setPriceCheck(check);setDrafts({});await pollSelectedPrices(check);}
    catch(error){if(mounted.current)setMessage(error instanceof Error?error.message:'価格確認の受付を確認できませんでした。①の連携情報更新から再確認してください。');}
    finally{flight.current=false;if(mounted.current)setBusy(false);}
  }
  async function inspectSelected(){
    if(!editable||!readPublicPrice||flight.current||Date.now()<publicRetryAt)return;
    const targets=chosen.filter(row=>!!row.source?.mercariPublicUrl);if(!targets.length)return;
    flight.current=true;setBusy(true);setMessage('選択した商品の公開価格を1件ずつ確認しています。');
    try{const stopped=await readSelectedMarkdownPublicPrices<MarkdownRowView,PublicPrice>(targets,async row=>{try{return await readPublicPrice(row);}catch{return {price:null,checkedAt:new Date().toISOString(),reason:'確認中に商品情報が変わったか、公開価格を取得できませんでした。再読み込みしてください。'};}},(row,result)=>setPublicPrices(previous=>({...previous,[row.id]:result})));
     if(stopped){setPublicRetryAt(Date.now()+Math.max(stopped.retryAfterSeconds??60,1)*1000);setMessage((stopped.reason??'利用制限のため確認を中止しました。')+(stopped.retryAfterSeconds!==undefined?` 再確認まで少なくとも${stopped.retryAfterSeconds}秒お待ちください。`:''));return;}setMessage('選択した商品の公開価格確認が終了しました。行を開いて試算できます。未確認の商品は実行できません。');}
    finally{flight.current=false;setBusy(false);}
  }
  async function reload(refreshCatalog=false) {
    if (flight.current || request || (jobId && !job?.terminal)) return;
    flight.current = true; setBusy(true);
    try { setData(await loadData(refreshCatalog)); setPriceCheck(null); setSelected(new Set()); setDrafts({}); setPublicPrices({}); setJob(null); setJobId(null); setMessage(refreshCatalog?"① 連携情報を更新し、対象を再照合しました。② 商品を選択して認証済み価格を確認してください。":"確認済みの価格を読み直しました。"); }
    catch(error) { setMessage(error instanceof Error?error.message:"再取得に失敗しました。表示は前回の取得結果です。"); }
    finally { flight.current = false; setBusy(false); }
  }
  async function refreshJob(id: string) {
    if (statusFlight.current) return;
    statusFlight.current = true;
    try { setJob(await getJob(id)); setMessage(""); }
    catch { setMessage("進捗を取得できませんでした。受付は取り消されていません。「進捗を再確認」で照合してください。"); }
    finally { statusFlight.current = false; }
  }
  useEffect(() => {
    if (!jobId || job?.terminal) return;
    void refreshJob(jobId);
    const timer = setInterval(() => void refreshJob(jobId), 4000);
    return () => clearInterval(timer);
  }, [jobId, job?.terminal]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(existing?: MarkdownRequestView) {
    if (flight.current || !data?.canEdit || !data.snapshotVersion) return;
    if (!existing && (!validSelection||!termsAccepted)) return;
    const next = existing ?? { mutationId: crypto.randomUUID(), termsAccepted:true as const, snapshotVersion: data.snapshotVersion, items: plans.map(item => ({ id: item.row.id, expectedUpdatedAt: item.row.updatedAt, yahooPrice: item.price! })) };
    setRequest(next); setConfirming(false); setBusy(true); flight.current = true; setMessage("");
    try { const result = await submitData(next); setJobId(result.jobId); setRequest(null); setJob({ id: result.jobId, status: "queued", terminal: false, items: next.items.map(item => ({ id: item.id, channels: data.items.find(row => row.id === item.id)!.channels.map(channel => ({ channel: channel.channel, label: channel.label, status: "queued" })) })) }); }
    catch(error) {if((error as {rejected?:boolean})?.rejected){setRequest(null);setConfirming(false);setTermsAccepted(false);setMessage(error instanceof Error?error.message:'受け付けられませんでした。最新情報を再読み込みしてください。');}else setMessage("受付結果を確認できませんでした。結果は未確認です。同じ受付番号で照合してください。"); }
    finally { flight.current = false; setBusy(false); }
  }
  function applyDiscount() {
    if (!editable || !chosen.length) return;
    const values = chosen.map(row => ({ row, price: discountedYahooPrice(row.yahooPrice, discount, discountMode) }));
    if (values.some(value => value.price === null || !plan(value.row, value.price).valid)) { setMessage("値引きを反映できません。正の金額・1円以上の変更後価格・確認済みの価格を指定してください。率引きは0%より大きく100%未満です。"); return; }
    setDrafts(previous => ({ ...previous, ...Object.fromEntries(values.map(value => [value.row.id, String(value.price)])) }));
    setMessage(`${values.length}件の入力に反映しました。変更前後を確認してから実行してください。`);
  }
  return <div className="mx-auto min-w-0 max-w-[1640px] space-y-4 text-slate-800">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="mb-1 text-xs font-bold tracking-widest text-slate-500">EC出品 / 価格管理</div><h2 className="text-2xl font-bold">値下げ</h2><p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600">Yahoo!の販売価格を基準に、連携商品の価格をまとめて見直します。入力を確認し、実行した商品だけ各販売先へ反映します。</p></div><button type="button" className={button} disabled={busy || !!request || (!!jobId && !job?.terminal)} onClick={() => void reload()}>確認済み価格を再読込</button>{(!data||data.canEdit)&&<button type="button" className={button} disabled={busy||!!request||!!jobId&&!job?.terminal} onClick={()=>void reload(true)}>eコンビニの出品情報を更新</button>}</div>
    <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm"><div className="flex flex-wrap gap-x-8 gap-y-2"><p className="font-medium">連携商品 <strong>{data?.items.length ?? "—"}</strong>件</p><p className="text-slate-500">確認日時: {data?.checkedAt ? new Date(data.checkedAt).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" }) : "未確認"}（日本時間）</p></div><p className="mt-2 leading-relaxed text-slate-600">BASE・メルカリはYahoo!との<strong>現在価格の差額</strong>を維持します。現在価格を確認できない商品は実行できません。</p>{data && <p className="mt-2 text-xs text-slate-500">未連携 {data.unlinkedCount}件 · 連携先不明 {data.ambiguousCount}件 <Link href="/inventory/listings" className="ml-2 text-blue-800 underline">連携を確認</Link></p>}{data?.unlinked?.length ? <details className="mt-3"><summary className="cursor-pointer text-blue-800">未連携の商品を確認</summary><ul className="mt-2 space-y-2">{data.unlinked.map(product=><li key={product.productId}><Link href={'/inventory/listings?econveniProduct='+encodeURIComponent(product.productId)} className="underline">{product.title}（{product.productId}）</Link></li>)}</ul></details>:null}{data?.warnings.map((warning, index) => <p key={index} className="mt-2 text-amber-800">{warning}</p>)}{data && !data.canEdit && <p className="mt-2 font-medium text-amber-800">閲覧専用です。価格の入力・実行はできません。</p>}</section>
    {data?.catalogStale&&data.canEdit&&<section className="rounded-xl border-2 border-amber-400 bg-amber-50 p-4 text-sm" aria-label="連携情報の更新が必要"><p className="font-bold">連携情報が古いため、先に①の更新が必要です。</p><p className="mt-2">①連携情報を更新して対象を再照合 → ②商品を選択して認証済み価格を確認 → ③結果を待つ → ④取得できた価格で試算。更新に失敗した場合、価格確認や変更は実行しません。</p><button type="button" className={button+" mt-3"} disabled={busy||!!request||!!jobId&&!job?.terminal} onClick={()=>void reload(true)}>① 今すぐ連携情報を更新・再照合</button></section>}
    {data?.canEdit&&!data.catalogStale&&<p className="rounded-lg bg-blue-50 p-3 text-sm">①連携情報の確認済みです。②商品を選択して価格確認を開始し、③結果を待ってから④試算してください。全販路の認証済み現在価格が揃うまで価格変更はできません。</p>}
    {requestPrices&&<button type="button" className={button} disabled={!editable||!!priceCheck||!chosen.some(row=>row.source?.priceReadEligible)} onClick={()=>void requestSelectedPrices()}>② 選択商品の認証済み価格を確認（価格変更なし）</button>}
    {priceCheck&&<button type="button" className={button} disabled={busy} onClick={()=>void checkSelectedResults()}>③ 価格確認の結果を再確認</button>}
    {message && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm leading-relaxed">{message}</p>}
    {request && <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm"><p className="font-bold">受付結果が未確認です</p><p className="mt-1">重複した価格変更を防ぐため、入力と新しい実行を停止しています。</p><button type="button" className={button + " mt-3"} disabled={busy} onClick={() => void submit(request)}>同じ受付番号で照合</button></div>}
    {jobId && <section aria-label="価格変更の進捗" className="rounded-xl border border-blue-200 bg-blue-50 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-bold">{job?.terminal ? "価格変更の結果" : "価格変更を受け付けました"}</h3><p className="mt-1 text-sm text-slate-600">{job?.terminal ? "各販売先の結果を確認してください。続けて変更するには最新価格を再読込してください。" : "この画面で販売先ごとの進捗を確認できます。再実行せず、完了をお待ちください。"}</p></div><button type="button" className={button} onClick={() => void refreshJob(jobId)}>進捗を再確認</button></div><p className="mt-2 break-all text-xs text-slate-500">受付番号: {jobId}</p><div className="mt-3 space-y-3">{job?.items.map(item => <div key={item.id} className="rounded-lg bg-white p-3"><p className="break-words text-sm font-medium">{item.name ?? data?.items.find(row => row.id === item.id)?.name ?? item.id}</p><ul className="mt-2 flex flex-wrap gap-2">{item.channels.map(channel => <li key={channel.channel} className={`rounded border px-2 py-1 text-xs ${["failed", "unknown"].includes(channel.status) ? "border-amber-300 bg-amber-50 text-amber-900" : "border-slate-200"}`}><strong>{channel.label}</strong> · {statusText[channel.status] ?? channel.status}{channel.message && <span className="block max-w-md whitespace-normal pt-1">{channel.message}</span>}</li>)}</ul></div>)}</div></section>}
    {data && <><section aria-label="商品と値引きの操作" className="space-y-4 rounded-xl border border-slate-200 bg-white p-4"><div className="flex flex-wrap items-center justify-between gap-3"><label className="block w-full max-w-md text-xs font-medium text-slate-600">商品名・管理番号で検索<input value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} placeholder="商品を検索" className="mt-1 block min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"/></label><div className="flex flex-wrap items-center gap-2 text-sm"><strong>{selected.size}件選択中</strong>{readPublicPrice&&<button type="button" className={button} disabled={!editable||Date.now()<publicRetryAt||!chosen.some(row=>!!row.source?.mercariPublicUrl)} onClick={()=>void inspectSelected()}>選択商品の公開価格を確認</button>}<span className="text-xs text-slate-500">最大50件</span><button type="button" className={button} disabled={!editable || !selected.size} onClick={() => setSelected(new Set())}>選択を解除</button></div></div><div className="flex flex-wrap items-end gap-2 rounded-lg bg-slate-50 p-3"><label className="text-xs font-medium text-slate-600">選択した商品の値引き方法<select value={discountMode} disabled={!editable} onChange={event => setDiscountMode(event.target.value as "yen" | "percent")} className="mt-1 block min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"><option value="yen">円引き</option><option value="percent">率引き（%）</option></select></label><label className="text-xs font-medium text-slate-600">{discountMode === "yen" ? "値引き額（円）" : "値引き率（%）"}<input inputMode={discountMode === "yen" ? "numeric" : "decimal"} value={discount} disabled={!editable} onChange={event => setDiscount(event.target.value)} className="mt-1 block min-h-10 w-28 rounded-lg border border-slate-300 px-3 text-sm" placeholder={discountMode === "yen" ? "例: 1000" : "例: 10"}/></label><button type="button" className={button} disabled={!editable || !selected.size || !discount} onClick={applyDiscount}>入力へ反映</button><p className="w-full text-xs leading-relaxed text-slate-500">現在のYahoo!価格から計算します。率引き後の価格は1円未満を切り捨て。入力へ反映しても販売価格はまだ変わりません。</p></div></section>
      <label className="block text-sm">並べ替え <select className={button} value={sort} onChange={e=>{setSort(e.target.value as MarkdownSort);setPage(0);}}>{markdownSortOptions.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="w-full min-w-[1160px] table-fixed text-sm"><caption className="sr-only">連携商品の価格一覧。変更販売価格にYahoo!の新価格を入力します。</caption><thead className="bg-slate-50 text-xs text-slate-600"><tr><th className="w-12 p-3"><input type="checkbox" className="h-5 w-5" aria-label="表示中の価格確認対象を選択・解除" disabled={!editable || !selectable.length} checked={selectable.length > 0 && selectable.every(row => selected.has(row.id))} onChange={event => { const checked = event.target.checked; setSelected(previous => { const next = new Set(previous); selectable.forEach(row => { if (!checked) next.delete(row.id); else if (next.size < 50) next.add(row.id); }); return next; }); }}/></th><th className="w-[30%] p-3 text-left">商品</th><th className="w-32 p-3 text-right">購入金額 ＋ 送料<br/><span className="font-normal">1点当たり</span></th><th className="w-20 p-3 text-right">販売日数</th><th className="w-[21%] p-3 text-left">現在販売価格</th><th className="w-[23%] p-3 text-left">変更販売価格<br/><span className="font-normal">Yahoo!価格を入力</span></th></tr></thead><tbody className="divide-y divide-slate-100">{visible.map(row => {
        const value = drafts[row.id] ?? "";
        const price = parseMarkdownPrice(value);
        const preview = price === null ? null : plan(row, price);
        const invalid = !!value && (!preview?.valid || !row.eligible);
        return <tr key={row.id} className={selected.has(row.id) ? "bg-blue-50/60" : ""}><td className="p-3 align-top"><input type="checkbox" className="h-5 w-5" aria-label={`${row.name}を選択`} checked={selected.has(row.id)} disabled={!editable || !canSelect(row) || (!selected.has(row.id) && selected.size >= 50)} onChange={() => setSelected(previous => toggleMarkdownSelection(previous, row.id))}/></td><td className="p-3 align-top"><div className="flex items-start gap-3"><button type="button" className="h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50 disabled:cursor-default" disabled={!row.imageUrl} onClick={() => setPhoto(row)} aria-label={`${row.name}の画像を拡大`}>{row.imageUrl ? <img src={row.imageUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover"/> : <span className="text-xs text-slate-400">画像なし</span>}</button><div className="min-w-0"><a href={`/inventory/${encodeURIComponent(row.id)}`} className="whitespace-normal break-words font-medium leading-relaxed text-blue-900 underline decoration-blue-200 underline-offset-2">{row.name}</a><p className="mt-2 break-all text-xs text-slate-500">{row.displayId}</p>{!row.eligible && <p className="mt-2 rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">実行不可 · {row.reason ?? "販売価格・連携情報が未確認"}</p>}</div></div></td><td className="p-3 text-right align-top tabular-nums"><p className="font-bold">{money(row.totalCost)}</p></td><td className="p-3 text-right align-top tabular-nums">{row.sellingDays === null ? <span className="text-xs text-slate-500">未確認</span> : <><strong>{row.sellingDays}</strong><span className="ml-1 text-xs text-slate-500">日</span></>}</td><td className="p-3 align-top"><ChannelPrices channels={row.channels}/></td><td className="p-3 align-top"><label className="sr-only" htmlFor={`markdown-price-${row.id}`}>{row.name}の変更Yahoo価格</label><div className="flex items-center gap-2"><span className="text-slate-400">¥</span><input id={`markdown-price-${row.id}`} inputMode="numeric" value={value} disabled={!editable || !row.eligible} onChange={event => setDrafts(previous => ({ ...previous, [row.id]: event.target.value }))} aria-invalid={invalid} aria-describedby={invalid ? `markdown-error-${row.id}` : undefined} placeholder="新価格" className={`min-h-11 w-full min-w-0 rounded-lg border bg-white px-3 text-right font-bold tabular-nums outline-none focus:ring-2 focus:ring-blue-200 disabled:bg-slate-100 ${invalid ? "border-red-400" : "border-slate-300"}`}/></div>{invalid && <p id={`markdown-error-${row.id}`} className="mt-2 text-xs text-red-700">{preview?.reason ?? "現在より低い、1円以上の整数を入力してください。"}</p>}{preview?.valid && <div className="mt-3 border-t border-blue-100 pt-3"><ChannelPrices channels={preview.channels} changing/></div>}{selected.has(row.id)&&row.source&&<MarkdownReferencePreview key={row.source.updatedAt+row.source.channels.YAHOO.currentPrice} row={row.source} observed={publicPrices[row.id]}/>}</td></tr>;
      })}</tbody></table>{!rows.length && <p className="p-10 text-center text-sm text-slate-500">{query ? "条件に合う商品はありません。" : "対象の連携商品はありません。"}</p>}</div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500"><p>{rows.length ? `${page * 50 + 1}–${Math.min((page + 1) * 50, rows.length)} / ${rows.length}件` : "0件"} · 横にスクロールして各販売先の価格を確認できます。</p><div className="flex gap-2"><button type="button" className={button} disabled={!page} onClick={() => setPage(previous => previous - 1)}>前へ</button><button type="button" className={button} disabled={(page + 1) * 50 >= rows.length} onClick={() => setPage(previous => previous + 1)}>次へ</button></div></div>
      <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 p-4 shadow-lg"><div><p className="font-bold">{selected.size}件を選択中</p><p className="mt-1 text-xs text-slate-500">{selected.size && !validSelection ? "取得済みの価格・参考試算は選択した商品の行で確認できます。実行には全対象販路の認証済み現在価格と有効な新価格が必要です。" : "次の画面で変更前後を確認できます。"}</p></div><button type="button" className={primary} disabled={!editable || !validSelection} onClick={() => {setTermsAccepted(false);setConfirming(true);}}>変更内容を確認</button></div>
    </>}
    <section aria-label="処理履歴" className="rounded-xl border bg-white p-4"><h3 className="font-bold">処理履歴</h3><p className="my-2 text-sm">画面を閉じた後も、ここから販売先ごとの結果を確認できます。</p><button type="button" className={button} onClick={()=>void listJobs().then(setHistory).catch(()=>setMessage("履歴を取得できません。"))}>処理履歴を更新</button>{history.map(past=><div key={past.id} className="mt-3 border-t pt-3"><p className="break-all text-sm">{past.id} · {statusText[past.status]??past.status}</p><button type="button" className={button} onClick={()=>{setJob(past);setJobId(past.id);void refreshJob(past.id);}}>この処理の結果を確認</button></div>)}</section>
    {photo && <Modal title="商品画像" onClose={() => setPhoto(null)}><img src={photo.imageUrl!} alt={photo.name} className="mx-auto max-h-[65dvh] max-w-full object-contain"/><p className="mt-3 break-words text-sm">{photo.name}</p></Modal>}
    {confirming && <Modal title={`${selected.size}件の価格変更を確認`} onClose={() => setConfirming(false)}><p className="text-sm leading-relaxed text-slate-600">この操作で連携先の実際の販売価格を変更します。現在価格の差額を維持した各販売先の金額を確認してください。</p><div className="my-4 space-y-3">{plans.map(item => <div key={item.row.id} className="rounded-xl border border-slate-200 p-4"><p className="mb-3 break-words font-medium">{item.row.name}</p>{item.result && <ChannelPrices channels={item.result.channels} changing/>}</div>)}</div><p className="my-3 flex flex-wrap gap-4 text-sm"><a href={MARKDOWN_YAHOO_TERMS} target="_blank" rel="noopener noreferrer" className="underline">LINEヤフー共通利用規約（別タブ）</a><a href={MARKDOWN_YAHOO_GUIDELINES} target="_blank" rel="noopener noreferrer" className="underline">Yahoo!オークションガイドライン（別タブ）</a></p><label className="my-4 flex min-h-11 items-center gap-3 rounded-lg bg-slate-100 p-3 text-sm"><input type="checkbox" checked={termsAccepted} onChange={e=>setTermsAccepted(e.target.checked)}/>Yahoo利用規約とガイドラインに同意して更新する</label><div className="flex flex-wrap justify-end gap-2"><button type="button" className={button} onClick={() => setConfirming(false)}>キャンセル</button><button type="button" className={primary} disabled={busy || !validSelection || !termsAccepted} onClick={() => void submit()}>この{selected.size}件の価格変更を実行</button></div></Modal>}
  </div>;
}
