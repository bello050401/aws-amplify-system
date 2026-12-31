"use client";

import { useEffect, useRef, useState } from "react";
import { loadEconveniProduct, reconcileEconveniProduct, saveEconveniProduct } from "@/app/actions/econveniEditOnly";
import type { EditOnlyField, EditOnlyReview } from "@/lib/listing/econveni/editOnlyModel";
import { useUnsavedChanges } from "../../../../UnsavedChangesProvider";

const fieldGroups: { label: string; fields: { key: EditOnlyField; label: string; kind: "text" | "description" | "price" }[] }[] = [
  { label: "Yahoo!オークション", fields: [
    { key: "products_name", label: "商品名", kind: "text" },
    { key: "products_description", label: "商品説明（HTML）", kind: "description" },
    { key: "products_price", label: "開始価格（円）", kind: "price" },
    { key: "products_willprice", label: "即決価格（円）", kind: "price" },
  ] },
  { label: "メルカリShops", fields: [
    { key: "mercariShops_name", label: "商品名", kind: "text" },
    { key: "mercariShops_description", label: "商品説明", kind: "description" },
    { key: "mercariShops_price", label: "価格（円）", kind: "price" },
  ] },
  { label: "BASE", fields: [
    { key: "base_title", label: "商品名", kind: "text" },
    { key: "base_detail", label: "商品説明", kind: "description" },
    { key: "base_price", label: "価格（円）", kind: "price" },
  ] },
  { label: "その他の商品説明", fields: [
    { key: "fril_detail", label: "ラクマ商品説明", kind: "description" },
    { key: "explanation", label: "その他商品説明", kind: "description" },
  ] },
];
const allFields = fieldGroups.flatMap(group => group.fields);
const button = "rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40";
const primary = "rounded-lg bg-teal-800 px-4 py-2 text-sm font-medium text-white hover:bg-teal-900 disabled:opacity-40";
type Values = Partial<Record<EditOnlyField, string>>;
type Status = "READY" | "VERIFIED" | "UNKNOWN" | "CONFLICT";

export function EconveniEditForm({ productId }: { productId: string }) {
  const [review, setReview] = useState<EditOnlyReview | null>(null);
  const [values, setValues] = useState<Values>({});
  const [status, setStatus] = useState<Status>("READY");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const inFlight = useRef(false);
  const { setDirty, guardedNavigate, registerBlocker } = useUnsavedChanges();
  const markerKey = `bello:econveni-edit:${productId}`;
  const changes: Values = Object.fromEntries(allFields
    .filter(field => review && field.key in review.fields && values[field.key] !== review.fields[field.key])
    .map(field => [field.key, values[field.key] ?? ""]));
  const changedFields = allFields.filter(field => field.key in changes);
  const locked = status === "UNKNOWN" || status === "CONFLICT" || !!pendingId;
  const readOnly = locked || status === "VERIFIED";
  const invalidPrice = changedFields.some(field => field.kind === "price" && !/^(0|[1-9]\d{0,9})$/.test(changes[field.key] ?? ""));

  useEffect(() => {
    setDirty(changedFields.length > 0);
    return () => setDirty(false);
  }, [changedFields.length, setDirty]);
  useEffect(() => {
    // Require the dedicated review screen before every write, including navigation saves.
    registerBlocker("econveni-edit-review", changedFields.length > 0 || locked || busy ? { discard: () => {} } : null);
    return () => registerBlocker("econveni-edit-review", null);
  }, [changedFields.length, locked, busy, registerBlocker]);

  function remember(id: string) {
    setPendingId(id);
    try { localStorage.setItem(markerKey, id); } catch { /* Server receipt also survives navigation. */ }
  }
  function clearPending() {
    setPendingId(null);
    try { localStorage.removeItem(markerKey); } catch { /* Server receipt remains authoritative. */ }
  }
  function accept(result: Awaited<ReturnType<typeof loadEconveniProduct>>) {
    setMessage(result.message);
    if (!result.ok) return false;
    setReview(result.review);
    setValues({ ...result.review.fields });
    setStatus(result.status);
    setConfirming(false);
    if (result.status === "VERIFIED") clearPending();
    else if (result.review.operationId && (result.status === "UNKNOWN" || result.status === "CONFLICT")) remember(result.review.operationId);
    return true;
  }
  useEffect(() => {
    let active = true;
    let remembered: string | null = null;
    try { remembered = localStorage.getItem(markerKey); } catch { /* Reading can be unavailable. */ }
    if (remembered) { setPendingId(remembered); setStatus("UNKNOWN"); }
    // Reconcile the remembered attempt before loading a new editable review: a
    // fresh load may replace a verified receipt with the next review token.
    const initialRead = remembered
      ? reconcileEconveniProduct({ productId, operationId: remembered })
      : loadEconveniProduct(productId);
    void initialRead.then(result => {
      if (!active) return;
      accept(result);
    }).catch(() => {
      if (active) setMessage("商品を読み込めませんでした。時間をおいて再読み込みしてください。");
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
    // Each route mounts a separate editor; do not reload over in-progress input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId]);

  async function reload() {
    if (inFlight.current || locked) return;
    inFlight.current = true;
    setBusy(true);
    if (!locked) setStatus("READY");
    try {
      const result = await loadEconveniProduct(productId);
      if (!result.ok) { setReview(null); setValues({}); }
      accept(result);
    }
    catch { setReview(null); setValues({}); setMessage("商品を読み込めませんでした。再読み込みしてください。"); }
    finally { inFlight.current = false; setBusy(false); }
  }
  async function save() {
    if (inFlight.current || !review || !confirming || locked || !changedFields.length || invalidPrice) return;
    inFlight.current = true;
    setBusy(true);
    const requestId = crypto.randomUUID();
    remember(requestId);
    try {
      const result = await saveEconveniProduct({ productId, snapshotToken: review.snapshotToken, changes, requestId });
      if (!result.ok) {
        // The action has finished. A fresh consistent receipt read distinguishes a
        // pre-send rejection from a reserved write whose result is still uncertain.
        setStatus("UNKNOWN");
        setConfirming(false);
        const fresh = await loadEconveniProduct(productId);
        if (fresh.ok && fresh.status === "READY") {
          clearPending();
          accept(fresh);
          setMessage(result.message);
        } else {
          if (fresh.ok) accept(fresh);
          else setMessage(result.message);
        }
      } else accept(result);
    } catch {
      setStatus("UNKNOWN");
      setConfirming(false);
      setMessage("保存結果を確認できませんでした。「保存結果を確認」から確認してください。");
    } finally { inFlight.current = false; setBusy(false); }
  }
  async function reconcile() {
    const operationId = review?.operationId ?? pendingId;
    if (inFlight.current || !operationId) return;
    inFlight.current = true;
    setBusy(true);
    try { accept(await reconcileEconveniProduct({ productId, operationId })); }
    catch { setMessage("保存結果を取得できませんでした。時間をおいてもう一度確認してください。"); }
    finally { inFlight.current = false; setBusy(false); }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <button type="button" className="text-sm text-teal-800 hover:underline" onClick={() => guardedNavigate("/inventory/listings")}>← EC出品一覧</button>
      <div>
        <h2 className="text-xl font-bold">eコンビニの商品 #{productId}</h2>
        <p className="mt-2 text-sm text-slate-600">商品情報と価格をeコンビニに保存します。各ECへの公開・再出品は別の操作です。</p>
        {review && <p className="mt-1 text-xs text-slate-500">eコンビニ アカウント #{review.accountId}</p>}
      </div>
      {message && <div role="status" aria-live="polite" className={`whitespace-pre-wrap rounded-lg border p-4 text-sm ${status === "VERIFIED" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-950"}`}>
        <p className="font-semibold">{status === "VERIFIED" ? "保存後の商品を読み直して確認済み" : status === "CONFLICT" ? "保存内容との違いを確認してください" : status === "UNKNOWN" ? "保存結果の確認が必要です" : "商品情報"}</p>
        <p className="mt-1">{message}</p>
      </div>}
      {locked && <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy || !(review?.operationId ?? pendingId)} className={primary} onClick={() => void reconcile()}>{busy ? "確認中…" : "保存結果を確認"}</button>
        <p className="text-sm text-slate-600">保存は再送せず、現在の商品を読み直します。</p>
      </div>}
      {status === "VERIFIED" && <button type="button" disabled={busy} className={button} onClick={() => void reload()}>{busy ? "商品を読み込み中…" : "最新の商品を読み込んで編集を続ける"}</button>}
      {!review && !locked && <button type="button" disabled={busy} className={button} onClick={() => void reload()}>{busy ? "商品を読み込み中…" : "再読み込み"}</button>}
      {review && !confirming && <>
        {fieldGroups.map(group => group.fields.some(field => field.key in review.fields) && <section key={group.label} className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-4 font-bold">{group.label}</h3>
          <div className="space-y-4">{group.fields.filter(field => field.key in review.fields).map(field => <label key={field.key} className="block text-sm font-medium text-slate-800">
            <span>{field.label}</span>
            {field.kind === "description" ? <>
              <textarea rows={10} spellCheck={false} disabled={busy || readOnly} value={values[field.key] ?? ""} onChange={event => setValues(previous => ({ ...previous, [field.key]: event.target.value }))} className="mt-2 block w-full rounded-lg border border-slate-300 p-3 font-normal leading-7 disabled:bg-slate-50" />
              <span className="mt-1 block text-xs font-normal text-slate-500">{field.key === "products_description" ? "HTMLのタグと改行を保って編集してください。" : "入力した改行を保って保存します。"}</span>
            </> : <input type="text" inputMode={field.kind === "price" ? "numeric" : undefined} disabled={busy || readOnly} value={values[field.key] ?? ""} onChange={event => setValues(previous => ({ ...previous, [field.key]: event.target.value }))} className={`mt-2 block rounded-lg border border-slate-300 p-3 font-normal disabled:bg-slate-50 ${field.kind === "price" ? "w-full max-w-xs" : "w-full"}`} />}
          </label>)}</div>
        </section>)}
        {!readOnly && <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={primary} disabled={busy || !changedFields.length || invalidPrice} onClick={() => setConfirming(true)}>変更内容を確認</button>
          {invalidPrice && <p role="alert" className="text-sm text-red-700">価格は0以上の整数で入力してください。</p>}
          {!changedFields.length && <p className="text-sm text-slate-500">変更はありません。</p>}
        </div>}
      </>}
      {review && confirming && <section className="rounded-xl border border-slate-200 p-5">
        <h3 className="text-lg font-bold">保存する変更</h3>
        <p className="mt-1 text-sm text-slate-600">商品 #{productId} の変更箇所を確認してください。</p>
        <div className="my-5 space-y-5">{fieldGroups.map(group => group.fields.filter(field => field.key in changes).map(field => <div key={field.key}>
          <h4 className="mb-2 text-sm font-semibold">{group.label} · {field.label}</h4>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="min-w-0 rounded-lg bg-slate-50 p-3"><p className="mb-2 text-xs text-slate-500">現在</p><pre className="whitespace-pre-wrap break-words font-sans text-sm leading-7">{review.fields[field.key] || "（空欄）"}</pre></div>
            <div className="min-w-0 rounded-lg bg-teal-50 p-3"><p className="mb-2 text-xs text-teal-800">変更後</p><pre className="whitespace-pre-wrap break-words font-sans text-sm leading-7">{changes[field.key] || "（空欄）"}</pre></div>
          </div>
        </div>))}</div>
        <div className="flex flex-wrap gap-3">
          <button type="button" className={primary} disabled={busy || locked} onClick={() => void save()}>{busy ? "保存・確認中…" : "eコンビニに保存"}</button>
          <button type="button" className={button} disabled={busy} onClick={() => setConfirming(false)}>編集に戻る</button>
        </div>
      </section>}
    </div>
  );
}
