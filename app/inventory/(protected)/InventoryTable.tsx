"use client";
import {useInventoryView} from "../useInventoryView";
import { useInventorySelection } from "./InventorySelectionProvider";
import { CategoryMultiSelect } from "../CategoryMultiSelect";
import {productUpdatedAt} from "@/lib/inventory/productDates";
import {inventoryCategoryIds} from "@/lib/inventory/categories";

import { useMemo, useState } from "react";
import {InventoryPhotoPreview} from "./InventoryPhotoPreview";
import {InlineNameInput} from "./InlineNameInput";
import Link from "next/link";
import type { CustomFieldDefinitionRow, InventoryListRow, MasterOption, StatusOption } from "@/lib/inventory/queries";
import { INVENTORY_LIST_COLUMNS, MIN_COLUMN_WIDTH, dynamicColumnDefsFrom, type InventoryListColumnDef } from "@/lib/inventory/listColumns";
import { INLINE_EDIT_FIELDS, inlineFieldKey, isInlineEditableColumn, type StaticInlineEditFieldKey, type InlineEditFieldKey } from "@/lib/inventory/inlineEdit";
import { ALL_EXTENDED_FIELDS } from "@/lib/inventory/extendedFields";
import {inventoryFieldLabel} from "@/lib/inventory/fieldLabel";
import {useInventoryListDensity} from "../useInventoryListDensity";
import { formatJstDate } from "@/lib/inventory/formatJst";
import { buildDetailHref } from "@/lib/inventory/listReturnParams";
import { useInventoryListColumns } from "../useInventoryListColumns";
import { InventoryThumbnail } from "../InventoryThumbnail";
import { resolveListPhotoUrl, type PhotoThumbnailChoice } from "@/lib/photoRegistration/gallerySelection";
import { useDirectEdit } from "./DirectEditProvider";
import { InventoryCardList } from "./InventoryCardList";
import { salePeriodDays } from "@/lib/inventory/salePeriod";

interface InventoryTableProps {
  /** Server-captured JST calendar day; present only for sale-period sorting. */
  salePeriodToday?: number;
  rows: InventoryListRow[];
  categories: MasterOption[];
  locations: MasterOption[];
  categoriesById: Record<string, MasterOption>;
  locationsById: Record<string, MasterOption>;
  statusesById: Record<string, StatusOption>;
  /** 追加項目(CustomFieldDefinition)を動的な一覧列として表示するため(夜間開発指示書 §11)。 */
  customFieldDefs: CustomFieldDefinitionRow[];
  /**
   * QA005: 現在の検索条件/ページングを正規化したクエリ文字列
   * (lib/inventory/listReturnParams.ts参照)。商品リンクに `from` として
   * 埋め込み、詳細画面の「在庫一覧へ戻る」がこの一覧の状態へ戻れるよう
   * にする。空文字列(検索条件無し)なら `from` を付けない。
   */
  listReturnQuery: string;
  /**
   * Photo RegistrationでこのページのInventoryに紐づけたトップ画像
   * (inventoryIsPrimary優先)の署名済みURL — inventoryId→URL(無ければ
   * null)。app/inventory/(protected)/page.tsxがrows全体に対して1回だけ
   * まとめて取得する(N+1回避、lib/photoRegistration/webAdapter.tsの
   * listPrimaryPhotoThumbnails参照)。Inventory.images由来の
   * mainImageThumbnailKeyより優先してカード画像に表示する。
   */
  photoThumbnails?: Record<string, PhotoThumbnailChoice>;
}

/** `cf:<fieldKey>`列(動的なCustomField列)の値をrow.customFieldsから読む — 静的列と混在した同じレンダリングループから、どちらの種類の列かをkeyの接頭辞だけで判定できる。 */
function customFieldValueFromRow(row: InventoryListRow, columnKey: string): string {
  const fieldKey = columnKey.slice(3);
  const v = row.customFields?.[fieldKey];
  return v === null || v === undefined ? "" : String(v);
}

function formatYen(value: number | null): string {
  if (value === null) return "-";
  return value.toLocaleString("ja-JP");
}

function formatDate(iso: string): string {
  // 表示は必ずJST固定。実行環境のタイムゾーンに任せるとSSR(UTC)と
  // ブラウザ(JST)で別の日付になり、hydrationが壊れる
  // (実測: Server "2026/8/31" / Client "2026/8/30" — formatJst.ts参照)。
  return formatJstDate(iso);
}

function formatAwsDate(value: string | null): string {
  return value ? value.replace(/-/g, "/") : "-";
}

const numCell = "px-2 py-1 text-right tabular-nums overflow-hidden";
const cell = "px-2 py-1 overflow-hidden";
/** 一覧直接編集で入力中のセルは<td>のpaddingを持たない — inputClass自身のpx-2 py-1がinsetを肩代わりする(二重padding防止、通常表示との密度統一)。 */
const editableCell = "overflow-hidden";

/** 右寄せ表示する列(数値系)。幅そのものはlib/inventory/listColumns.tsのdefaultWidth + ユーザーのドラッグ操作(useInventoryListColumns.widths)へ一本化した — 列幅の初期値・保存値を二重管理しない。 */
const RIGHT_ALIGN_COLUMNS = new Set(["quantity", "purchasePrice", "plannedSalePrice", "salePrice", "saleCommission"]);

function renderReadOnlyCell(
  key: string,
  row: InventoryListRow,
  categoriesById: Record<string, MasterOption>,
  locationsById: Record<string, MasterOption>,
  statusesById: Record<string, StatusOption>,
  photoThumbnails: Record<string, PhotoThumbnailChoice>,
  imageLoading: "lazy" | "eager" = "lazy",
): React.ReactNode {
  if (key.startsWith("cf:")) {
    const value = customFieldValueFromRow(row, key);
    return (
      <span className="block truncate text-gray-600" title={value || undefined}>
        {value || "-"}
      </span>
    );
  }
  switch (key) {
    case "image":
      // "list" (3:2, object-contain) — see InventoryThumbnail's own
      // comment. row.mainImageThumbnailKey (master指示書 Phase B) is the
      // resolved top image's small thumbnail when one exists, falling
      // back to the original (row.mainImageStorageKey) otherwise — see
      // lib/inventory/queries.ts's toListRow / imageTypes.ts's
      // effectiveListThumbnailKey. This is the ONLY place in the app that
      // ever requests the thumbnail instead of the original; every other
      // screen (detail/gallery/edit preview) still uses the original.
      return (
        <InventoryThumbnail
          storageKey={row.mainImageThumbnailKey}
          directUrl={resolveListPhotoUrl(row.mainImageIsPrimary, photoThumbnails[row.id]) ?? row.mainImageSignedUrl}
          alt={row.name}
          size="list"
          loading={imageLoading}
        />
      );
    case "status": {
      const status = row.statusId ? statusesById[row.statusId] : undefined;
      return status ? (
        <span className="inline-block border border-gray-300 px-1.5 py-0.5 text-[11px] text-gray-700">{status.label}</span>
      ) : (
        <span className="text-gray-300">-</span>
      );
    }
    case "sku":
      return <span className="block truncate font-mono text-[12px] text-gray-700">{row.displayId}</span>;
    case "name":
      return (
        <span className="inventory-product-name block whitespace-normal break-words font-medium leading-relaxed text-gray-900" title={row.name}>
          {row.name}
        </span>
      );
    case "quantity":
      return row.quantityUnset ? "—" : row.quantity;
    case "location": {
      const location = row.locationId ? locationsById[row.locationId] : undefined;
      return (
        <span className="block truncate text-gray-600" title={location?.name}>
          {location?.name ?? "-"}
        </span>
      );
    }
    case "category": {
      const categoryNames = inventoryCategoryIds(row).map(id=>categoriesById[id]?.name).filter(Boolean);
      return (
        <span className="block whitespace-normal break-words text-xs leading-5 text-gray-600" title={categoryNames.join("、")}>
          {categoryNames.join(" / ") || "-"}
        </span>
      );
    }
    case "purchasePrice":
      return formatYen(row.purchasePrice);
    case "plannedSalePrice":
      return formatYen(row.plannedSalePrice);
    case "salePrice":
      return formatYen(row.salePrice);
    case "note":
      return (
        <span className="block truncate text-gray-500" title={row.note ?? undefined}>
          {row.note ?? ""}
        </span>
      );
    case "updatedAt":
      return formatDate(productUpdatedAt(row));
    case "unit":
      return row.unit ?? "-";
    case "barcode":
      return <span className="block truncate font-mono text-[12px] text-gray-600">{row.barcode ?? "-"}</span>;
    case "saleCommission":
      return formatYen(row.saleCommission);
    case "market":
      return row.market ?? "-";
    case "saleStartDate":
      return formatAwsDate(row.saleStartDate);
    case "saleEndDate":
      return formatAwsDate(row.saleEndDate);
    case "width":
      return row.width ?? "-";
    case "depth":
      return row.depth ?? "-";
    case "height":
      return row.height ?? "-";
    case "conditionRating":
      return (
        <span className="block truncate text-gray-600" title={row.conditionRating ?? undefined}>
          {row.conditionRating ?? "-"}
        </span>
      );
    case "damageNotes":
      return (
        <span className="block truncate text-gray-600" title={row.damageNotes ?? undefined}>
          {row.damageNotes ?? "-"}
        </span>
      );
    case "transactionDate":
      return formatAwsDate(row.transactionDate);
    case "transactionType":
      return row.transactionType ?? "-";
    case "adminMemo":
      return (
        <span className="block truncate text-gray-600" title={row.adminMemo ?? undefined}>
          {row.adminMemo ?? "-"}
        </span>
      );
    default:
      return null;
  }
}

/**
 * The editable-cell counterpart to renderReadOnlyCell, used only while
 * 一覧直接編集 is active (統合改善指示書 §11) — only for the whitelisted
 * columns lib/inventory/inlineEdit.ts declares safe for quick inline
 * edits. Every input is *uncontrolled-looking* but backed by
 * DirectEditProvider's edits map: `value` always falls back to the row's
 * current saved value when there's no pending edit, so an untouched cell
 * shows exactly what renderReadOnlyCell would.
 */
function renderEditableCell(
  column: InlineEditFieldKey,
  row: InventoryListRow,
  categories: MasterOption[],
  locations: MasterOption[],
  getValue: ReturnType<typeof useDirectEdit>["getValue"],
  setValue: ReturnType<typeof useDirectEdit>["setValue"],
  saving: boolean,
  customFieldDefs: CustomFieldDefinitionRow[],
): React.ReactNode {
  // 通常表示の読み取り専用セル(<td>のpx-2 py-1だけがinsetで、中身の
  // <span>自体は余白を持たない)と見た目の密度を揃える(夜間開発の
  // フォローアップ: 「通常一覧とDirect Editでヘッダー幅感が違う」) —
  // 編集モードの<td>はpaddingを0にし(下のnumCell/cellの分岐参照)、
  // その分をinput自身のpx-2 py-1が肩代わりする。<td>のpaddingとinputの
  // paddingが二重にならないため、同じ列幅で読み取り時と編集時の実効的
  // な余白が一致する。
  const inputClass = "block w-full border border-gray-300 bg-white px-2 py-1 text-[12px] focus:border-gray-500 focus:outline-none";

  if(column.startsWith("cf:")) {
    const key=column.slice(3),def=customFieldDefs.find(d=>d.fieldKey===key);
    if(!def)return null;
    const patch=getValue(row,"customFieldChanges");
    const value=patch&&Object.hasOwn(patch,key)?patch[key]:row.customFields?.[key];
    const common={disabled:saving,className:inputClass,"aria-label":def.label};
    if(def.fieldType==="SELECT")return <select {...common} value={String(value??"")} onChange={e=>setValue(row.id,column,e.target.value||null)}><option value="">未設定</option>{def.options.map(o=><option key={o} value={o}>{o}</option>)}</select>;
    if(def.fieldType==="TEXTAREA")return <textarea {...common} rows={3} value={String(value??"")} onChange={e=>setValue(row.id,column,e.target.value||null)} />;
    return <input {...common} type={def.fieldType==="NUMBER"?"number":def.fieldType==="DATE"?"date":def.fieldType==="URL"?"url":"text"} value={String(value??"")} onChange={e=>setValue(row.id,column,e.target.value===""?null:def.fieldType==="NUMBER"?Number(e.target.value):e.target.value)} />;
  }
  const staticColumn=column as StaticInlineEditFieldKey;
  const extension=ALL_EXTENDED_FIELDS.find(d=>d.key===column);
  if(extension?.type==="select") {
    const pending=getValue(row,inlineFieldKey(staticColumn)),value=pending===undefined?row[staticColumn as keyof InventoryListRow]:pending;
    return <select aria-label={extension.label} disabled={saving} className={inputClass} value={String(value??"")} onChange={e=>setValue(row.id,column,e.target.value||null)}>{extension.options?.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>;
  }
  switch (column) {
    case "name": {
      const value = getValue(row, "name") ?? row.name;
      return <InlineNameInput disabled={saving} value={value} onChange={value => setValue(row.id, column, value)} className={inputClass} />;
    }
    case "quantity": {
      const pending = getValue(row, "quantity");
      const value = pending === undefined ? (row.quantityUnset ? null : row.quantity) : pending;
      return (
        <input
          disabled={saving}
          type="number"
          value={value ?? ""}
          onChange={(e) => setValue(row.id, column, e.target.value === "" ? null : Number(e.target.value))}
          className={`${inputClass} text-right`}
        />
      );
    }
    case "location": {
      const pending = getValue(row, "locationId");
      const value = pending === undefined ? row.locationId : pending;
      return (
        <select disabled={saving} value={value ?? ""} onChange={(e) => setValue(row.id, column, e.target.value || null)} className={inputClass}>
          <option value="">未選択</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      );
    }
    case "category": {
      const pending = getValue(row, "categoryIds");
      const value = pending === undefined ? inventoryCategoryIds(row) : pending;
      return (
        <CategoryMultiSelect compact disabled={saving} value={value} options={categories}
          onChange={ids => setValue(row.id, column, ids)} />
      );
    }
    case "plannedSalePrice":
    case "salePrice":
    case "purchasePrice": {
      const current = column === "plannedSalePrice" ? row.plannedSalePrice : column === "salePrice" ? row.salePrice : row.purchasePrice;
      const pending = getValue(row, column);
      const value = pending === undefined ? current : pending;
      return (
        <input
          disabled={saving}
          type="number"
          value={value ?? ""}
          onChange={(e) => setValue(row.id, column, e.target.value === "" ? null : Number(e.target.value))}
          className={`${inputClass} text-right`}
        />
      );
    }
    case "market":
    case "transactionType": {
      const pending = getValue(row, column);
      const value = pending === undefined ? row[column] : pending;
      const options = ALL_EXTENDED_FIELDS.find(field => field.key === column)?.options ?? [];
      return <select disabled={saving} aria-label={inventoryFieldLabel(column)} value={value ?? ""} onChange={(e) => setValue(row.id, column, e.target.value || null)} className={inputClass}>
        <option value="">未設定</option>
        {value && !options.some(option => option.value === value) && <option value={value}>{value}（現在の値）</option>}
        {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>;
    }
    case "note":
    case "conditionRating":
    case "damageNotes": {
      const current = column === "note" ? row.note : column === "conditionRating" ? row.conditionRating : row.damageNotes;
      const pending = getValue(row, column);
      const value = pending === undefined ? current : pending;
      return (
        <textarea
          disabled={saving}
          value={value ?? ""}
          onChange={(e) => setValue(row.id, column, e.target.value || null)}
          rows={1}
          className={`${inputClass} resize-y`}
        />
      );
    }
    default: {
      const field=inlineFieldKey(staticColumn),pending=getValue(row,field);
      const value=pending===undefined?row[field as keyof InventoryListRow]:pending;
      const type=INLINE_EDIT_FIELDS[staticColumn].inputType;
      const common={disabled:saving,className:inputClass,"aria-label":inventoryFieldLabel(field)};
      if(type==="textarea")return <textarea {...common} rows={1} value={String(value??"")} onChange={e=>setValue(row.id,column,e.target.value||null)}/>;
      return <input {...common} type={type==="number"?"number":type==="date"?"date":"text"} value={String(value??"")} onChange={e=>setValue(row.id,column,e.target.value===""?null:type==="number"?Number(e.target.value):e.target.value)}/>;
    }
  }
}

/**
 * High-density table — deliberately not a card grid. Every data cell's
 * content is its own block-level Link into the detail page, so the whole
 * row reads as clickable without extra onClick wiring — EXCEPT while
 * 一覧直接編集 (統合改善指示書 §11) is active, when navigation is
 * disabled entirely and inline-editable cells become real inputs
 * instead (spec §21: 商品詳細への遷移と一覧直接編集は混ぜない).
 *
 * Which columns render, and in what order, is driven by
 * useInventoryListColumns (a per-browser localStorage preference set
 * from /inventory/settings) — the exact same component/props/sizing
 * either way, so the plain list and a 詳細検索-filtered result set can
 * never visually diverge: this is the only place either one renders a
 * row.
 */
export function InventoryTable({ rows, categories, locations, categoriesById, locationsById, statusesById, customFieldDefs, listReturnQuery, salePeriodToday, photoThumbnails = {} }: InventoryTableProps) {
  const [preview,setPreview]=useState<{id:string;name:string}|null>(null);
  const {density}=useInventoryListDensity();
  const {view}=useInventoryView();
  // 追加項目(CustomFieldDefinition)を動的な一覧列として扱う(夜間開発
  // 指示書 §11) — customFieldDefsが変わらない限りuseMemoで同じ配列参照
  // を保つ(useInventoryListColumns内のuseEffectの依存に使われるため)。
  const dynamicColumns: InventoryListColumnDef[] = useMemo(() => dynamicColumnDefsFrom(customFieldDefs), [customFieldDefs]);
  const { visibility, order, widths } = useInventoryListColumns(dynamicColumns);
  const columnByKey = new Map([...INVENTORY_LIST_COLUMNS, ...dynamicColumns].map((c) => [c.key, c]));
  const { enabled: directEditEnabled, getValue, setValue, isRowDirty, saving } = useDirectEdit();
  const visibleColumns = order.map((key) => columnByKey.get(key)).filter((c): c is NonNullable<typeof c> => Boolean(c) && visibility[c!.key] && !(!directEditEnabled && view.categoryPlacement==="name" && visibility.name && c!.key==="category"));

  const selection=useInventorySelection();

  // 列幅はlib/inventory/listColumns.tsのdefaultWidth(表示設定の「初期
  // 設定に戻す」で使う既定値)を基準に、useInventoryListColumns経由の
  // 保存済み値があればそちらを優先する — 通常表示・一覧直接編集どちら
  // も同じこの1系統だけを参照するため、モード切替で幅が変わることは
  // ない。マウスドラッグでの列幅リサイズ機能は撤回・削除済み(spec:
  // 「カテゴリを含め、列幅リサイズ機能の追加・修正は行わなくて構いま
  // せん」) — 幅を変える唯一の手段は今後 defaultWidth の値そのものを
  // 変更することか、表示設定画面の「初期設定に戻す」のみ。
  function widthFor(key: string): number {
    return widths[key] ?? columnByKey.get(key)?.defaultWidth ?? 100;
  }

  if (rows.length === 0) {
    return <p className="p-6 text-sm text-gray-400">該当する在庫がありません。</p>;
  }

  const totalWidth = (selection.editable?44:0)+visibleColumns.reduce((sum, col) => sum + widthFor(col.key), 0);

  return (
    <>
      {/* BELLO統合業務OS指示書(2026-08-30) §70/§72/§122: モバイル幅
          (`md`未満)ではこの高密度な表そのものではなく
          InventoryCardList(カード型一覧)を表示する — 列表示設定・
          一覧直接編集を持ち込まないシンプルな縦一列ビュー。 */}
      <div className="h-full md:hidden">
        <InventoryCardList rows={rows} categoriesById={categoriesById} locationsById={locationsById} statusesById={statusesById} listReturnQuery={listReturnQuery} photoThumbnails={photoThumbnails} />
      </div>
      <div className="hidden h-full overflow-auto md:block">
      {/* Keep configured widths as minima; let the product name use spare desktop space. */}
      <table data-density={density} className={`border-collapse border-r border-gray-200 text-[13px] ${density==="compact"&&!directEditEnabled?"[&_tbody_.inventory-product-name]:line-clamp-1 [&_tbody_img]:!h-10 [&_tbody_img]:!w-[60px] [&_tbody_td]:!py-1":""}`} style={{ tableLayout: "fixed", width: "100%", minWidth: totalWidth }}>
        <thead className="sticky top-0 z-10 bg-gray-50 text-[11px] text-gray-500">
          <tr className="border-b border-gray-200">
            {selection.editable&&<th style={{width:44}} className={view.pinFirstColumn?"sticky left-0 z-[2] bg-gray-50 px-3":"px-3"}><input type="checkbox" aria-label="このページを選択" checked={rows.every(row=>selection.selected.has(row.id))} ref={element=>{if(element)element.indeterminate=rows.some(row=>selection.selected.has(row.id))&&!rows.every(row=>selection.selected.has(row.id));}} onChange={()=>selection.toggleAll(rows.map(row=>row.id))} className="h-4 w-4 accent-teal-700" /></th>}
            {visibleColumns.map((col, columnIndex) => {
              const w = widthFor(col.key);
              const align = RIGHT_ALIGN_COLUMNS.has(col.key) ? "text-right" : "text-left";
              return (
                <th key={col.key} style={{ width: col.key === "name" ? undefined : w, minWidth: col.key === "name" ? w : MIN_COLUMN_WIDTH, ...(view.pinFirstColumn && columnIndex===0?{position:"sticky",left:selection.editable?44:0,zIndex:1,background:"#f9fafb"}:{}) }} className={`px-2 py-1.5 ${align}`}>
                  <span className="block truncate" title={col.label}>
                    {col.label}
                  </span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => {
            const href = buildDetailHref(row.id, listReturnQuery);
            const dirty = directEditEnabled && isRowDirty(row.id);
            const pinnedBackground=selection.selected.has(row.id)?"#f0fdfa":dirty?"#fffbeb":"#ffffff";
            return (
              <tr key={row.id} className={`border-b border-gray-100 ${selection.selected.has(row.id)?"bg-teal-50":dirty ? "bg-amber-50" : directEditEnabled ? "" : "hover:bg-gray-50"}`}>
                {selection.editable&&<td style={view.pinFirstColumn?{background:pinnedBackground}:undefined} className={view.pinFirstColumn?"sticky left-0 z-[2] bg-inherit px-3":"px-3"}><input type="checkbox" aria-label={`${row.name}を選択`} checked={selection.selected.has(row.id)} onChange={()=>selection.toggle(row.id)} className="h-4 w-4 accent-teal-700" /></td>}
                {visibleColumns.map((col, columnIndex) => {
                  const editable = directEditEnabled && isInlineEditableColumn(col.key, customFieldDefs);
                  const periodDays = salePeriodToday === undefined ? null : salePeriodDays(row.saleStartDate, salePeriodToday);
                  const w = widthFor(col.key);
                  return (
                    <td
                      key={col.key}
                      style={{ width: col.key === "name" ? undefined : w, minWidth: col.key === "name" ? w : MIN_COLUMN_WIDTH, ...(view.pinFirstColumn && columnIndex===0?{position:"sticky",left:selection.editable?44:0,zIndex:1,background:pinnedBackground}:{}) }}
                      className={editable ? editableCell : RIGHT_ALIGN_COLUMNS.has(col.key) ? numCell : cell}
                    >
                      {col.key==="name"&&view.categoryPlacement==="name"&&visibility.category&&!directEditEnabled&&<div className="mb-1 flex flex-wrap gap-1">{renderReadOnlyCell("category",row,categoriesById,locationsById,statusesById,photoThumbnails)}</div>}
                      {col.key === "name" && salePeriodToday !== undefined && <span className="float-right ml-2 whitespace-nowrap rounded bg-teal-50 px-1.5 text-xs tabular-nums text-teal-900" aria-label={periodDays === null ? "販売期間 未設定" : `販売期間 ${periodDays}日`}>{periodDays === null ? "販売期間 未設定" : `${periodDays}日`}</span>}
                      {col.key==="image" ? (
                        <button type="button" aria-label={row.name+"の写真を拡大"} title="写真を拡大" className="block rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700" onClick={()=>setPreview({id:row.id,name:row.name})}>
                          {renderReadOnlyCell(col.key, row, categoriesById, locationsById, statusesById, photoThumbnails, rowIndex < 12 ? "eager" : "lazy")}
                        </button>
                      ) : editable ? (
                        // `editable` already confirmed col.key passes
                        // isInlineEditableColumn above — TS just can't
                        // track a type guard through an intermediate
                        // boolean variable, hence the assertion.
                        renderEditableCell(col.key as InlineEditFieldKey, row, categories, locations, getValue, setValue, saving, customFieldDefs)
                      ) : directEditEnabled ? (
                        renderReadOnlyCell(col.key, row, categoriesById, locationsById, statusesById, photoThumbnails, rowIndex < 12 ? "eager" : "lazy")
                      ) : (
                        <Link href={href} prefetch={false} className="block">
                          {renderReadOnlyCell(col.key, row, categoriesById, locationsById, statusesById, photoThumbnails, rowIndex < 12 ? "eager" : "lazy")}
                        </Link>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      {preview&&<InventoryPhotoPreview key={preview.id} {...preview} onClose={()=>setPreview(null)}/>}
    </>
  );
}
