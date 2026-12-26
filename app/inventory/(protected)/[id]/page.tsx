import {purchaseCostLabel} from '@/lib/inventory/purchaseCost';
import {InventoryDetailDisplay} from "./InventoryDetailDisplay";
import {productUpdatedAt} from "@/lib/inventory/productDates";
import {mergedInventoryTarget} from "@/lib/outbound/mergeInventory";
import {unconvertedZaicoValues} from "@/lib/zaico/transition/rawValues";
import {categoryLabels} from "@/lib/inventory/categories";
import { ShippingReferencePriceSection } from "./listing/ShippingReferencePriceSection";
import Link from "next/link";
import SoldOutButton from './SoldOutButton';
import {QuantityTransferButton} from './QuantityTransferButton';
import StockSplitButton from './StockSplitButton';
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { canEditInventory, canHardDeleteInventory, getInventoryRole } from "@/lib/amplify/requireInventoryUser";
import {
  getInventoryDetail,
  listCategories,
  listAllCustomFieldDefinitions,
  listLocations,
  listStatuses,
} from "@/lib/inventory/queries";
import { InventoryImageGallery } from "../../InventoryImageGallery";
import { InventoryHeader } from "../../InventoryHeader";
import { DeleteInventoryButton } from "./DeleteInventoryButton";
import { InventoryHistoryTable } from "./InventoryHistoryTable";
import { InventoryQuantityPlanning } from "./InventoryQuantityPlanning";
import { DetailSection } from "./DetailSection";
import { formatFieldValue, type ExtraSectionField } from "./ExtendedFieldsSummary";
import { DetailInfoTable, type DetailInfoRow } from "./DetailInfoTable";
import {
  ALL_EXTENDED_FIELDS,
  INVENTORY_EXTENDED_SECTIONS,
  SALES_SECTION_ID,
  USED_GOODS_LEDGER_SECTION_ID,
} from "@/lib/inventory/extendedFields";
import { resolveTopImage, splitImagesByType } from "@/lib/inventory/imageTypes";
import { analysisReturnHref,jstDay } from "@/lib/inventory/analysisUi/model";
import { appendReturnParam, buildBackToListHref } from "@/lib/inventory/listReturnParams";
import { listInventoryPhotoAssetsAction } from "@/app/actions/photoRegistration";
import { PhotoAssetProductGallery } from "./PhotoAssetProductGallery";
import { resolveProductGallerySource } from "@/lib/photoRegistration/gallerySelection";
import { InventoryAuthTemporarilyUnavailable } from "../InventoryAuthTemporarilyUnavailable";
import { isCognitoRateLimitError } from "@/lib/amplify/cognitoTransientError";
import { inventorySpeedProbeEnabled, SPEED_PROBE_INVENTORY_ID } from "@/lib/inventory/speedProbeGate";
import { InventorySpeedProbeResult } from "./InventorySpeedProbeResult";
import { productCustomFields } from "@/lib/inventory/humanEdits";
import { signInventoryPreviews } from "@/lib/inventory/listImageUrls";
import { InventoryPreviewUrls } from "../../InventoryPreviewUrls";
import SupplierExtractionPanel from './SupplierExtractionPanel';
import {sourceIdentity} from '@/lib/procurement/extraction/jobs';

/** "60000" → "60,000円" — every price on this page (readable Japanese yen, not a bare number). */
function formatYen(value: number | null): string {
  return value === null ? "-" : `${value.toLocaleString("ja-JP")}円`;
}

/** ISO datetime → "2026/08/28 17:40" — exact zero-padded format; Intl's dateStyle/timeStyle shorthand drops the leading zero on month/day/hour, which doesn't match. */
function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
}

/** AWSDate "YYYY-MM-DD" → "YYYY/MM/DD"; plain string replace, never Date-parsed, so this can never shift a day from a timezone conversion. Empty/absent → "-" (spec A-4: 未入力も表示). */
function formatAwsDate(value: string | null): string {
  return value ? value.replace(/-/g, "/") : "-";
}

/**
 * D. 古物台帳・仕入情報の「品目・数量」— 単独フィールドとして存在しな
 * いため、既存の usedGoodsItemType（古物営業法台帳の「品目」に相当す
 * る既存フィールド）と purchaseQuantity（仕入数量）を組み合わせて自然
 * に構成する。spec原文は「商品名 + purchaseQuantity」を例示している
 * が、Inventory.name は在庫そのものの商品名であって古物台帳の「品目」
 * とは意味が異なる一方、usedGoodsItemType は既存スキーマ上すでに「品
 * 目」として定義済み（amplify/data/resource.tsのコメント参照）なの
 * で、そちらを再利用するのがA-3のSingle Source of Truthの趣旨に忠実。
 */
function formatItemTypeAndQuantity(itemType: string | null, quantity: number | null): string {
  if (!itemType && quantity === null) return "-";
  const typePart = itemType || "-";
  const qtyPart = quantity === null ? "-" : quantity.toLocaleString("ja-JP");
  return `${typePart}／数量: ${qtyPart}`;
}

/**
 * 在庫詳細画面 = PC「左：商品画像／右：商品情報」の2列構成（2026-08-28
 * 付の最新統合指示書 §15/§32で、直前の「画像を含めた全体1列縦スクロー
 * ル」から明示的に変更・優先された仕様）。新規登録/編集画面で保存でき
 * る項目はすべてここで確認できることが要件 —この画面のデータ取得は
 * 編集画面と同じ full InventoryDetail (拡張フィールド全項目・両方の
 * 画像タイプ・isPrimary・CustomFields)。
 *
 * P1 詳細遷移の待ち時間短縮(2026-09-12): 唯一の例外が更新履歴
 * (InventoryHistory)——本体(基本情報〜追加項目)はどれも「今すぐ
 * 見えないと画面として成立しない」情報だが、更新履歴だけはページ
 * 最下部の補助情報で、本体の描画を1往復ぶん遅らせてまで先に待つ理由が
 * ない。<Suspense>で分離し、InventoryHistoryTable(別コンポーネント、
 * lib/inventory/queries.tsのgetInventoryHistoryを個別に呼ぶ)側で
 * 遅延取得する——本体はgetInventoryDetail(historyを含まない、
 * Inventory.getのみ)の完了を待つだけで描画できる。履歴の取得が失敗
 * しても(InventoryHistoryTable内でcatchするため)このSuspense境界の
 * 外——本体やページ全体のerror境界(app/inventory/error.tsx)へは
 * 波及しない。
 *
 * 左カラム=商品画像1列、右カラム=基本情報→販売情報→サイズ情報→コン
 * ディション→古物台帳・仕入情報→管理情報→追加項目の縦積み1列。
 * 「画像＋情報＋右補助情報」の3列だったのが元の問題だったので、旧・
 * 独立した保管場所/メタ情報カラムは作らず、管理情報として右カラムの
 * 情報スタックに統合済み（前回のリライトから維持）。更新履歴だけは
 * 左右カラムの外、ページ下部に全幅で配置しページ全体のスクロールで
 * 読む。画像カラムの幅(380px)・画像サイズは、今回の2列化より前の
 * 3カラム版(f3bb5ea)のInventoryImageGallery呼び出しと同じ値へ揃えて
 * ある — 1列化の際に画像領域そのものを縮小した事実はなかったが
 * (InventoryImageGallery自体は今回まで一度も変更していない)、
 * グリッド列幅を明示的に380pxへ戻すことで指示書の「以前の画像領域を
 * 基準に戻す」を数値としても満たす。
 */
export default async function InventoryDetailPage(
  props: {
    params: Promise<{ id: string }>;
    /**
     * QA005: 一覧から遷移した際に付く `from` — 一覧の検索条件/ページング
     * を正規化したクエリ文字列(lib/inventory/listReturnParams.ts参照)。
     * 直リンク・改ざんされた値・存在しない場合は無視して通常一覧へ戻る。
     */
    searchParams: Promise<{ from?: string; salesFrom?:string }>;
  }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const role = await getInventoryRole();
  if (!role) return null;

  // item に依存しない2つ(ステータス・追加項目の定義)は、item の取得を
  // 待つ理由が無い。以前は item を取り切ってから4つまとめて投げていた
  // ので、独立した問い合わせが1往復ぶん後ろへずれていた。依存がある
  // カテゴリー/保管場所だけを次の段へ残す —— この2つは item の
  // categoryId/locationId を渡して「無効化済みでも名前が出る」ように
  // する必要があり、item より先には投げられない。
  let initialRead;
  try {
    initialRead = await Promise.all([
      getInventoryDetail(params.id, {consistentDirectRead: true}),
      listStatuses(),
      listAllCustomFieldDefinitions(),
      listInventoryPhotoAssetsAction(params.id),
      listCategories(),
      listLocations(),
    ] as const);
  } catch (error) {
    if (isCognitoRateLimitError(error)) return <InventoryAuthTemporarilyUnavailable />;
    throw error;
  }
  const [item, statuses, fieldDefs, photoAssetsResult, activeCategories, activeLocations] = initialRead;
  if (!item) notFound();
  const photoAssets = photoAssetsResult.ok ? photoAssetsResult.value.assets : [];
  const normalPhotoAssets = photoAssets
    .filter((asset) => asset.inventoryImageType !== "DAMAGE")
    .sort((a, b) => Number(b.inventoryIsPrimary === true) - Number(a.inventoryIsPrimary === true));
  const damagePhotoAssets = photoAssets.filter((asset) => asset.inventoryImageType === "DAMAGE");

  // Same reasoning as the edit page: a deactivated category/location must
  // still resolve to its name here rather than falling back to "-", since
  // this record still legitimately references it.
  let relatedRead;
  try {
    relatedRead = await Promise.all([
      item.categoryId && !activeCategories.some(category => category.id === item.categoryId) ? listCategories(item.categoryId) : activeCategories,
      item.locationId && !activeLocations.some(location => location.id === item.locationId) ? listLocations(item.locationId) : activeLocations,
      signInventoryPreviews(item.images),
    ] as const);
  } catch (error) {
    if (isCognitoRateLimitError(error)) return <InventoryAuthTemporarilyUnavailable />;
    throw error;
  }
  const [categories, locations, previewUrls] = relatedRead;

  const location = item.locationId ? locations.find((l) => l.id === item.locationId) : undefined;
  const status = item.statusId ? statuses.find((s) => s.id === item.statusId) : undefined;
  const mergedInto = mergedInventoryTarget(item.customFields);
  const canEdit = canEditInventory(role) && !mergedInto;
  const canDelete = canHardDeleteInventory(role) && !mergedInto;

  // QA005: 一覧から来た場合はその検索条件/ページングへ、直リンクの
  // 場合は通常一覧へ。編集画面へも同じ `from` を引き継ぎ、編集の
  // キャンセル/保存後にこの詳細へ戻ってきた際も条件を失わないようにする。
  const salesBack = analysisReturnHref(searchParams.salesFrom,jstDay());
  const backToListHref = salesBack ?? buildBackToListHref(searchParams.from);
  const editHref = appendReturnParam(`/inventory/${item.id}/edit`, searchParams.from);

  // 追加項目 (CustomFieldDefinition) — 常に全項目表示、未入力は"-"
  // (spec A-4)。socketType/legHeight/seatDimensions/packageSize/
  // usedGoodsFeature/salePriority 等、管理者が/inventory/settingsで自
  // 由に増減できる汎用フィールドなので、サイズ情報等の固定セクションへ
  // 個別に振り分けず、ここに一括表示する — 既存の区分(構造化された
  // extendedFields vs. 管理者定義のcustomFields)をそのまま維持する判
  // 断。spec C-3の「脚高/座面寸法/梱包サイズ」例示はここに含まれる。
  const fieldLabelByKey = new Map(fieldDefs.map((f) => [f.fieldKey, f.label]));
  const customFieldValues = productCustomFields(item.customFields);
  const customFieldRows: DetailInfoRow[] = fieldDefs.filter((def) => def.fieldKey !== "outboundName" && (def.isActive ||
    (customFieldValues[def.fieldKey] !== undefined && customFieldValues[def.fieldKey] !== null && customFieldValues[def.fieldKey] !== ""))).map((def) => ({
    label: def.isActive ? def.label : `${def.label}（無効）`,
    value: customFieldValues[def.fieldKey] === undefined || customFieldValues[def.fieldKey] === null || customFieldValues[def.fieldKey] === ""
      ? "-"
      : String(customFieldValues[def.fieldKey]),
  }));
  // 無効な定義の既存値も元の項目名で表示。定義が残っていない取込項目は
  // キー名を代用し、以前の値を隠さない。
  for (const [key, value] of Object.entries(customFieldValues)) {
    if (fieldLabelByKey.has(key) || key === "outboundName") continue;
    if (value === undefined || value === null || value === "") continue;
    customFieldRows.push({ label: key === "belloBrand" ? "ブランド" : key, value: String(value) });
  }
  customFieldRows.push({label:"出庫時の名前",value:String(customFieldValues.outboundName || "-")});

  // 販売情報 / サイズ情報 / コンディション — レジストリの並び順どおり
  // (A-3)。usedGoodsLedgerとadminMemoは、それぞれD/Eの固定要件により
  // 個別に手組みするため、ここでは除外する。
  const generalExtendedSections = INVENTORY_EXTENDED_SECTIONS.filter(
    (s) => s.id !== USED_GOODS_LEDGER_SECTION_ID && s.id !== "adminMemo",
  );
  const extendedRecord = Object.fromEntries(ALL_EXTENDED_FIELDS.map((f) => [f.key, item[f.key]]));
  // purchasePrice/salePrice are pre-existing core Inventory fields, not
  // part of the extendedFields registry — injected into their
  // spec-mandated section (販売情報's「販売価格」) via the same
  // section-id key the New/Edit forms use for the identical placement.
  const extendedExtra: Partial<Record<string, ExtraSectionField[]>> = {
    [SALES_SECTION_ID]: [{ label: "販売価格", rawValue: item.salePrice, display: formatYen(item.salePrice) }],
  };

  // D. 古物台帳・仕入情報 — この9項目の順序は仕様上固定 (「必ずこの順
  // 序を維持してください」)。extendedFields.tsのレジストリ順とは独立
  // に、ここで明示的に順序を組む。送料(shippingCost)は指定9項目には
  // 含まれていないが、編集画面には存在する既存フィールドなので
  // (A-2)、9項目の後ろに追加で表示する。
  const usedGoodsLedgerRows: DetailInfoRow[] = [
    { label: "取引の年月日", value: formatAwsDate(item.transactionDate) },
    { label: purchaseCostLabel(item), value: formatYen(item.purchasePrice) },
    { label: "品目・数量", value: formatItemTypeAndQuantity(item.usedGoodsItemType, item.purchaseQuantity) },
    { label: "取引区分", value: item.transactionType || "-" },
    { label: "真偽確認のためにとった措置の区分および方法", value: item.identityVerificationMethod || "-" },
    { label: "相手氏名", value: item.counterpartyName || "-" },
    { label: "職業", value: item.counterpartyOccupation || "-" },
    { label: "住所", value: item.counterpartyAddress || "-" },
    { label: "その日の仕入れ合計金額（他商品含む）", value: formatYen(item.dailyPurchaseTotal) },
    { label: "送料", value: formatYen(item.shippingCost) },
  ];

  // E. 管理情報 — 保管場所/作成日/更新日/作成者/更新者/管理メモを統合
  // (旧「独立した保管場所カード」+「管理メモ」セクションは廃止)。
  const managementRows: DetailInfoRow[] = [
    { label: "保管場所", value: location?.name ?? "-" },
    { label: "ページ作成日", value: formatDateTime(item.createdAt) },
    { label: "最終更新日時", value: formatDateTime(productUpdatedAt(item)) },
    { label: "作成者", value: item.createdBy ?? "-" },
    { label: "更新者", value: item.updatedBy ?? "-" },
    { label: "管理メモ", value: item.adminMemo || "-" },
  ];

  // 基本情報 (C-1)。「在庫ID」はZAICO由来商品ではZAICOの在庫IDを、
  // BELLO作成商品ではSKUをそのまま表示する導出値(displayId) —
  // 「SKU」自体は常にBELLO内部の管理番号として別行で確認できるように
  // する(在庫ID/SKU設計の再整理、lib/inventory/inventoryId.ts参照)。
  const basicRows: DetailInfoRow[] = [
    { label: "在庫ID", value: item.displayId },
    { label: "SKU", value: item.sku },
    { label: "物品名", value: item.name },
    { label: "カテゴリ", value: categoryLabels(item,categories).join(" / ") || "-" },
    { label: "数量", value: item.quantityUnset ? "未入力" : String(item.quantity) },
    { label: "単位", value: item.unit ?? "-" },
    { label: "QRコード・バーコード", value: item.barcode ?? "-" },
    { label: "備考", value: item.note || "-" },
  ];

  // B: NORMAL/DAMAGEを明確に分離。トップ画像を先頭へ寄せる既存ロジッ
  // クは維持。
  const { normal: normalImages, damage: damageImages } = splitImagesByType(item.images);
  const topImage = resolveTopImage(item.images);
  const orderedNormalImages = topImage ? [topImage, ...normalImages.filter((i) => i.storageKey !== topImage.storageKey)] : normalImages;
  const productGallery = resolveProductGallerySource(orderedNormalImages, normalPhotoAssets);
  const speedProbe = role === "ADMIN" && params.id === SPEED_PROBE_INVENTORY_ID && inventorySpeedProbeEnabled();

  return (
    <InventoryPreviewUrls key={item.id} urls={previewUrls}>
    <div className="flex h-full flex-col">
      <InventoryHeader role={role} center={<h1 className="text-base font-bold text-gray-900">在庫詳細</h1>} />
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        <Link prefetch={false} href={backToListHref} className="text-[12px] text-gray-500 hover:text-gray-900">
          {salesBack ? "← 分析の内訳へ戻る" : "← 在庫一覧へ戻る"}
        </Link>

        {role!=='VIEWER'&&!mergedInto&&<Link className="ml-4 text-sm font-semibold text-teal-800" href={'/inventory/messages?inventoryId='+encodeURIComponent(item.id)}>AIに依頼する</Link>}
        {mergedInto && <p className="my-3 rounded-lg bg-blue-50 p-3">この在庫は出庫先の商品に合算済みです。<Link prefetch={false} className="ml-2 text-blue-700 underline" href={`/inventory/${mergedInto}`}>現在の商品ページを開く</Link>（以下は元の商品情報・履歴です）</p>}
        <div className="mt-3 flex flex-col gap-4">
          <div>
            <div className="flex items-center gap-2">
              {status && <span className="border border-gray-300 px-1.5 py-0.5 text-[11px] text-gray-700">{status.label}</span>}
              <span className="font-mono text-[13px] text-gray-500">{item.displayId}</span>
            </div>
            <h2 className="mt-1 text-lg font-bold text-gray-900">{item.name}</h2>
          </div>
          {/* G: 編集/複製/削除 — spec自身が「今回は無理にsticky化しなく
              ても構いません」としているため、単純に上部据え置き。 */}
          <div className="flex items-center gap-3">
            {canEdit && (
              <div className="flex gap-2">
                <Link prefetch={false} href={editHref} className="border border-gray-300 px-3 py-1.5 text-[12px] text-gray-700 hover:bg-gray-50">
                  編集
                </Link>
                {role === "ADMIN" && <SoldOutButton item={item}/>}
                <StockSplitButton item={item}/><QuantityTransferButton item={item}/>
                <Link prefetch={false} href={`/inventory/new?duplicateFrom=${item.id}`} className="border border-gray-300 px-3 py-1.5 text-[12px] text-gray-700 hover:bg-gray-50">
                  複製
                </Link>
                {/* BELLO統合改修 master指示書 Phase D — EC出品機能への
                    唯一の導線。この詳細画面自体のレイアウト/密度は他に
                    一切変更しない(実際の出品UI・下書き編集は独立した
                    サブページ app/inventory/(protected)/[id]/listing/
                    にある)。 */}
                <Link prefetch={false} href={`/inventory/${item.id}/listing`} className="border border-gray-300 px-3 py-1.5 text-[12px] text-gray-700 hover:bg-gray-50">
                  EC出品
                </Link>
              </div>
            )}
            {canDelete && <DeleteInventoryButton inventoryId={item.id} label={`${item.displayId} ${item.name}`} />}
          </div>
        </div>
        {speedProbe && <InventorySpeedProbeResult endAt={process.env.INVENTORY_SPEED_PROBE_END_AT!} />}
        {role === "VIEWER" && <p className="mt-1 text-[11px] text-gray-400">VIEWER権限のため、編集・複製・削除は行えません。</p>}

        {/* PC「左：商品画像／右：商品情報」の2列。lg未満（モバイル/狭幅）
            では1カラムへ積み上げる — DOM順(画像→情報)がそのままモバイ
            ルでの上から下の並びになるので、別途reorderは不要。画像列は
            2列化より前の3カラム版と同じ380px固定。 */}
        <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[380px_1fr]">
          {/* 左カラム: 商品画像。NORMAL/DAMAGEは明確に分離。 */}
          <div>
            <div data-inventory-speed-gallery={speedProbe ? "primary" : undefined}>
              {productGallery.kind === "INVENTORY" ? (
                <InventoryImageGallery images={productGallery.images} alt={item.name} title="商品画像" speedProbe={speedProbe} />
              ) : (
                <PhotoAssetProductGallery inventoryId={item.id} initialAssets={productGallery.assets} title="商品画像" speedProbe={speedProbe} />
              )}
            </div>
            {productGallery.kind === "INVENTORY" && normalPhotoAssets.length > 0 ? (
              <div data-inventory-speed-gallery={speedProbe ? "secondary" : undefined}>
                <PhotoAssetProductGallery inventoryId={item.id} initialAssets={normalPhotoAssets} title="撮影画像" speedProbe={speedProbe} />
              </div>
            ) : null}
            {productGallery.kind === "PHOTO_ASSET" && orderedNormalImages.length > 0 ? (
              <div data-inventory-speed-gallery={speedProbe ? "secondary" : undefined}>
                <InventoryImageGallery images={orderedNormalImages} alt={item.name} title="既存画像" speedProbe={speedProbe} />
              </div>
            ) : null}
            <div className="mt-6">
              <InventoryImageGallery images={damageImages} alt={`${item.name} 傷・汚れ`} title="傷・汚れ写真" hideIfEmpty />
              <PhotoAssetProductGallery inventoryId={item.id} initialAssets={damagePhotoAssets} title="傷・汚れ写真" />
            </div>
          </div>

          {/* 右カラム: 商品情報を1列で縦積み。基本情報→販売情報→サイズ
              情報→コンディション→古物台帳・仕入情報→管理情報→追加項目。 */}
          <div>
            <InventoryDetailDisplay groups={[
              {title:"基本情報",rows:basicRows},
              ...generalExtendedSections.map(section=>({title:section.title,rows:[...section.fields.map(field=>({label:field.label,value:formatFieldValue(field,extendedRecord[field.key])})),...(extendedExtra[section.id]??[]).map(field=>({label:field.label,value:field.rawValue==null||field.rawValue===""?"-":field.display??String(field.rawValue)}))]})),
              {title:"古物台帳・仕入情報",rows:usedGoodsLedgerRows},
              {title:"管理情報",rows:managementRows},
              {title:"追加項目",rows:customFieldRows},
            ]}/>
            {unconvertedZaicoValues(item.customFields).length>0&&<DetailSection title="ZAICOの元の値"><DetailInfoTable rows={unconvertedZaicoValues(item.customFields).map(v=>({label:v.name,value:v.value}))}/></DetailSection>}
            <ShippingReferencePriceSection key={item.id} inventoryId={item.id}/>
            {sourceIdentity(item as unknown as Record<string,unknown>)&&<SupplierExtractionPanel inventoryId={item.id} canEdit={canEditInventory(role)}/>}

          </div>
        </div>

        {/* 更新履歴 — 左右カラムの外、ページ下部に全幅で配置。独立した
            小さいスクロール領域は持たず、ページ全体の縦スクロールで確
            認する。日時/操作/変更内容/実行者の高密度テーブル。 */}
        <div className="mt-8 max-w-4xl border-t border-gray-100 pt-3">
          <p className="mb-1.5 text-[11px] font-bold text-gray-400">更新履歴</p>
          {/* P1 詳細遷移の待ち時間短縮: 本体の描画をInventoryHistoryの
              クエリで足止めしないためのSuspense境界。fallbackは本体側と
              同じインデント・フォントサイズの単純なテキストのみ
              (テーブル自体を先に描くとヘッダー確定前に列幅が変わって
              しまうため、テーブルごとfallback側に含める)。 */}
          <Suspense fallback={<p className="text-[12px] text-gray-400">読み込み中…</p>}>
            <InventoryHistoryTable inventoryId={item.id} />
          </Suspense>
        </div>
        <InventoryQuantityPlanning inventoryId={item.id} version={item.updatedAt} editHref={canEdit ? editHref : undefined}
          admin={role === "ADMIN"} title={item.name}
          storageKey={productGallery.kind === "INVENTORY" ? productGallery.images[0]?.storageKey ?? null : null}
          imageUrl={productGallery.kind === "PHOTO_ASSET" ? productGallery.assets[0]?.processedUrl ?? null : null} />
      </div>
    </div>
    </InventoryPreviewUrls>
  );
}
