import {InventoryBulkControls} from "./InventoryBulkPanel";
import {Suspense} from 'react';
import {PendingPaymentSnapshot} from './PendingPaymentSnapshot';
import {withListImageUrls} from '@/lib/inventory/listImageUrls';
import {browserListRow} from '@/lib/inventory/browserListRow';
import {selectableLocations} from "@/lib/inventory/locationChoices";
import { getInventoryRole } from "@/lib/amplify/requireInventoryUser";
import {
  listCategories,
  listCustomFieldDefinitions,
  listInventory,
  listInventoryAdvanced,
  listInventorySimpleSearch,
  listLocations,
  listStatuses,
} from "@/lib/inventory/queries";
import { buildSearchFieldDefs, completeConditions, STATIC_SEARCH_FIELDS, type AdvancedSearchQuery } from "@/lib/inventory/advancedSearch";
import { listInventoryOffsetPage } from "@/lib/inventory/inventoryPage";
import { buildListReturnQuery } from "@/lib/inventory/listReturnParams";
import { InventoryTotalCount } from "./InventoryTotalCount";
import { InventoryQuantityTotal } from "./InventoryQuantityTotal";
import { InventoryHeader } from "../InventoryHeader";
import { DirectEditProvider } from "./DirectEditProvider";
import { InventorySidebar } from "./InventorySidebar";
import { InventoryToolbar } from "./InventoryToolbar";
import { InventoryAdvancedSearchPanel } from "./InventoryAdvancedSearchPanel";
import { InventoryTableWithPhotos } from "./InventoryTableWithPhotos";
import { InventoryPagination } from "./InventoryPagination";
import { InventoryListTools } from "./InventoryListTools";
import { parseInventoryListSort } from "@/lib/inventory/searchSort";
import { todayJstDay } from "@/lib/inventory/salePeriod";
import { InventorySpeedProbeLink } from "./InventorySpeedProbeLink";
import { inventorySpeedProbeEnabled, SPEED_PROBE_INVENTORY_ID } from "@/lib/inventory/speedProbeGate";

interface InventoryListPageProps {
  searchParams: Promise<{
    q?: string;
    categoryIds?: string; // comma-separated (統合改善指示書 §9: 複数カテゴリOR)
    locationId?: string;
    statusId?: string;
    advanced?: string;
    /** 詳細検索の実際の条件 — JSON文字列(lib/inventory/advancedSearch.tsのAdvancedSearchQuery)。存在し、有効な条件を1件以上含む場合のみ詳細検索モードになる。 */
    adv?: string;
    limit?: string;
    offset?: string;
    sort?: string;
    direction?: string;
  }>;
}

function parseAdvancedQuery(raw: string | undefined): AdvancedSearchQuery | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as AdvancedSearchQuery;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.conditions)) return null;
    return { combinator: parsed.combinator === "OR" ? "OR" : "AND", conditions: parsed.conditions };
  } catch {
    return null; // 壊れた/手編集されたURLは「詳細検索なし」として無視する — エラー画面にしない
  }
}

export default async function InventoryListPage(props: InventoryListPageProps) {
  const searchParams = await props.searchParams;
  const started = performance.now();
  const role = await getInventoryRole();
  // The (protected) layout already redirects a non-authorized visitor
  // before this page ever renders, so `role` is never null here in
  // practice — this narrows the type without duplicating that redirect.
  if (!role) return null;
  const authorizedAt = performance.now();

  const limit = searchParams.limit === "100" ? 100 : 50;
  const advancedOpen = searchParams.advanced === "1";
  const categoryIds = searchParams.categoryIds ? searchParams.categoryIds.split(",").filter(Boolean) : [];
  const offset = Math.max(0, Number(searchParams.offset) || 0);
  const sort = parseInventoryListSort(searchParams.sort, searchParams.direction);
  const customSort = sort.field !== "updatedAt" || sort.direction !== "desc";

  const advancedQueryRaw = parseAdvancedQuery(searchParams.adv);
  const advancedConditions = advancedQueryRaw ? completeConditions(advancedQueryRaw) : [];
  // 有効な条件が1件も無いadvクエリ(全部空欄のまま送信した等)は詳細検索
  // モードとして扱わない — 通常の一覧表示にフォールバックする。
  const advancedQuery: AdvancedSearchQuery | null =
    advancedQueryRaw && advancedConditions.length > 0 ? { ...advancedQueryRaw, conditions: advancedConditions } : null;
  const hasQuickSearchText = Boolean(searchParams.q?.trim());
  // 商品名・番号、詳細条件、左側の絞り込みをANDで組み合わせる。
  //
  // QA-006 P2: 一方でサイドバーのカテゴリ/保管場所は無視しない —
  // 修正前はここでも「詳細検索中は無視」だったため、詳細検索の結果を
  // 表示中にサイドバーでカテゴリ/保管場所をクリックすると、adv/advanced
  // がURLごと消え、詳細検索条件も表示状態も黙って失われていた(実機
  // 再現: /inventory?q=B000002→詳細検索→在庫ID/含む/B000002→左カテゴリ
  // 『チェア』クリック→categoryIds=cat-chairだけの通常一覧に化ける)。
  // カテゴリ/保管場所は下のlistInventoryAdvanced呼び出しへAND条件として
  // 渡し(lib/inventory/queries.ts参照)、結果が両方の条件に一致するよう
  // にする——URLだけadv/advancedを保持して結果には反映しない、という
  // 見せかけの修正はしない。
  // A sparse category/location filter otherwise walks every GSI page in
  // sequence. Reuse the existing projected, parallel search for filters too.
  const hasSidebarFilter = categoryIds.length > 0 || Boolean(searchParams.locationId || searchParams.statusId);
  const searchMode: "advanced" | "quick" | "plain" = advancedQuery || customSort ? "advanced" : hasQuickSearchText || hasSidebarFilter ? "quick" : "plain";

  // 2026-09-04 性能総点検: マスタ4種と在庫の取得を**同時に**始める。
  //
  // 以前はマスタを待ってから在庫を取りに行っていた。この2つには依存が
  // 無い(在庫の絞り込み条件はURLのクエリだけで決まる)ので、直列に
  // 並べていたぶんがそのまま待ち時間になっていた ——
  // マスタ側は4本を並列に投げていたのに、その全体が在庫の前に挟まって
  // いたため、画面は「マスタの最遅 + 在庫」を待っていた。
  //
  // 通常の一覧(検索していない)だけを先に走らせる…はずだったが、QA-002の
  // 調査で分かった原因候補: クイック検索(商品検索ボックスのq、詳細検索
  // ではない方)もfieldDefs(=マスタから作る検索フィールド定義)には
  // 依存していない — listInventorySimpleSearchの引数はfilters/offset/
  // limitだけで、fieldsByKeyを渡す先はlistInventoryAdvancedだけ
  // (lib/inventory/queries.ts参照)。マスタを待たないと投げられないのは
  // 詳細検索(advanced)だけなので、quickもplainと同じくここで先に走らせる。
  const filters = { categoryIds, locationId: searchParams.locationId, statusId: searchParams.statusId };
  const plainPagePromise = searchMode === "plain" ? listInventoryOffsetPage(filters, { offset, limit }) : null;
  const quickSearchPromise =
    searchMode === "quick"
      ? listInventorySimpleSearch(
          { q: searchParams.q, categoryIds, locationId: searchParams.locationId, statusId: searchParams.statusId },
          { offset, limit },
        )
      : null;
  // listInventoryOffsetPageは内部で自分のエラーを飲み込んで常にresolve
  // するが、listInventorySimpleSearchは(trySearchFastが失敗した後の)
  // フルスキャン経路でDynamoDBの例外をそのまま投げうる。ここでは
  // Promise.all(マスタ4種)の完了を待ってから初めてawaitするため、
  // マスタ取得中にこれが先に失敗すると、その時点ではまだ誰も
  // rejectionを見ていない — Node既定の`--unhandled-rejections=throw`
  // (v15+)ではプロセスごと落ちる。空のcatchで「見ている」ことにして
  // 黙らせつつ、本来のエラー処理は下のawait時点(unwrap後)にそのまま
  // 委ねる(rethrowはしない — 同じpromiseをawaitする側に届く)。
  quickSearchPromise?.catch(() => {});

  // Built-in conditions compare stored values/IDs, not master labels. Start
  // their search beside the masters. Custom definitions must be loaded first.
  const staticFields = new Map(STATIC_SEARCH_FIELDS.map(f => [f.key,f]));
  const earlyAdvancedPromise = searchMode === "advanced" &&
    (!advancedQuery || advancedQuery.conditions.every(c => staticFields.has(c.field))) &&
    (staticFields.has(sort.field) || sort.field === "salePeriod")
      ? listInventoryAdvanced(advancedQuery ?? {combinator:"AND",conditions:[]},staticFields,
          {offset,limit},{...filters,q:searchParams.q,sort})
      : null;
  earlyAdvancedPromise?.catch(() => {});
  // Start thumbnail signing while masters load, using only authorized rows.
  const earlyRowsPromise = quickSearchPromise ?? earlyAdvancedPromise ?? plainPagePromise;
  const earlyImagesPromise = earlyRowsPromise?.then(result => withListImageUrls(result.items));
  earlyImagesPromise?.catch(() => {});


  const [categories, locations, statuses, customFieldDefs] = await Promise.all([
    listCategories(),
    listLocations(),
    listStatuses(),
    listCustomFieldDefinitions(),
  ]);
  const mastersReadyAt = performance.now();

  const fieldDefs = buildSearchFieldDefs(customFieldDefs, { categories, locations, statuses });
  const fieldsByKey = new Map(fieldDefs.map((f) => [f.key, f]));

  // 検索していない通常の一覧（＝日常的に最も多い経路）は、GSIへの
  // Queryで**表示するページだけ**を取る。従来はここで全5,313件を読んで
  // から50件をsliceしており、実測でTTFB約8秒のほぼ全部がこれだった。
  //
  // テキスト検索・詳細検索は、条件がDynamoDBのKeyCondition/Filterだけ
  // では表現できない（部分一致・AND/OR混在）ので従来経路のまま。
  // 検索は利用者が明示的に行う操作で、一覧を開くたびに走るものではない。
  // マスタと同時に走らせておいた結果をここで受け取る(上の Promise 参照)。
  const pagedResult = plainPagePromise ? await plainPagePromise : null;

  // GSIに1件も出てこない場合（バックフィル未完了など）は、黙って0件と
  // 表示せず従来経路へ落とす。§13.2「エラーや取りこぼしを0件と混同しない」。
  const fallbackNeeded = pagedResult !== null && !pagedResult.usedIndex;

  const listResult =
    searchMode === "advanced"
      ? await (earlyAdvancedPromise ?? listInventoryAdvanced(advancedQuery ?? {combinator:"AND",conditions:[]}, fieldsByKey, { offset, limit },
          { ...filters, q: searchParams.q, sort }))
      : quickSearchPromise
        ? await quickSearchPromise
        : fallbackNeeded
          ? await listInventory(filters, { offset, limit })
          : null;

  const dataReadyAt = performance.now();
  const signedRows = earlyImagesPromise && !fallbackNeeded ? await earlyImagesPromise : await withListImageUrls(listResult ? listResult.items : pagedResult!.items);
  const rows = signedRows.map(browserListRow);
  const timing = {
    auth: Math.round(authorizedAt - started),
    data: Math.round(dataReadyAt - authorizedAt),
    masters: Math.round(mastersReadyAt - authorizedAt),
    signing: Math.round(performance.now() - dataReadyAt),
    total: Math.round(performance.now() - started),
    listPayloadBeforeBytes: Buffer.byteLength(JSON.stringify(signedRows)),
    listPayloadBytes: Buffer.byteLength(JSON.stringify(rows)),
  };
  // 総件数は行の表示を待たせない（Suspenseで後から差し込む）。検索経路は
  // 従来どおり集計済みの値をそのまま使う。
  const knownTotal = listResult ? listResult.total : null;
  const hasNext = listResult ? listResult.offset + limit < listResult.total : pagedResult!.hasNext;

  // Plain objects, not Maps — this now crosses into InventoryTable, a
  // Client Component (it needs to read the column-visibility preference
  // from localStorage), and a plain object is unambiguously serializable
  // across that server/client boundary.
  const categoriesById = Object.fromEntries(categories.map((c) => [c.id, c]));
  const locationsById = Object.fromEntries(locations.map((l) => [l.id, l]));
  const statusesById = Object.fromEntries(statuses.map((s) => [s.id, s]));

  const baseParams = {
    q: searchParams.q,
    categoryIds: categoryIds.length > 0 ? categoryIds.join(",") : undefined,
    locationId: searchParams.locationId,
    statusId: searchParams.statusId,
    advanced: searchParams.advanced,
    adv: searchParams.adv,
    sort: searchParams.sort,
    direction: searchParams.direction,
  };

  // QA005: 一覧→詳細→(一覧へ戻る)で検索条件が消える不具合の修正。
  // baseParamsに offset/limit を加えたものを1本のクエリ文字列にまとめ、
  // 商品リンク(InventoryTable/InventoryCardList)へ `from` として渡す。
  // offset/limitは既定値(0/50)の時は省く — InventoryPaginationの
  // hrefForと同じ「既定値はURLに出さない」流儀に合わせる。検索条件・
  // ページングが何も無ければ空文字列になり、詳細URLに `from` を付けない
  // (従来どおりの素の "/inventory/{id}")。
  const listReturnQuery = buildListReturnQuery({
    ...baseParams,
    offset: offset > 0 ? String(offset) : undefined,
    limit: limit !== 50 ? String(limit) : undefined,
  });

  // BELLO統合改修 master指示書 §8修正後: 3経路すべてがlib/inventory/
  // queries.tsのfetchAllInventoryRecordsベースのSearchPage(常に
  // `total`を含む)を返すため、これはもう「ページ内件数」へフォール
  // バックする必要がない — フィルタ/検索条件に対する正確な総件数。
  // 検索経路はすでに件数を持っているのでそのまま出す。通常の一覧は
  // 描画後にクライアントから取りに行く（サーバー描画に全件走査を
  // 含めない — 含めると、その失敗が画面ごと巻き込む）。
  const totalLabel =
    knownTotal !== null ? `${knownTotal.toLocaleString("ja-JP")}件` : <InventoryTotalCount filters={filters} />;

  return (
    // DirectEditProvider (一覧直接編集の状態) wraps both InventoryHeader's
    // center content (InventoryToolbar's 直接編集ボタン/DirectEditControls)
    // and the table body below — they're siblings in the DOM but share
    // one Context so the header button can drive what the table renders.
    // See that file's own comment.
    <DirectEditProvider rows={rows}>
      <div className="flex h-full flex-col">
        {/* どちらの取得経路を通ったかを、画面には出さずDOMにだけ残す。
            速度改善が実際に効いているか、GSI経路が落ちて従来経路へ
            退避していないかを、実機で確認できるようにするため。
            秘密値は含まない（経路名とエラー名だけ）。 */}
        <span
          hidden
          data-inventory-source={pagedResult === null ? "search" : pagedResult.usedIndex ? "index" : "fallback"}
          data-inventory-index-error={pagedResult?.indexFailureReason ?? ""}
          data-inventory-timing={JSON.stringify(timing)}
        />
        <InventoryHeader role={role} center={<span className="text-sm font-semibold text-gray-600">BELLO 在庫管理</span>} />
        <div className="shrink-0 border-b border-gray-200 bg-white px-5 py-3">
            <InventoryToolbar
              resultQuery={listReturnQuery}
              role={role}
              q={searchParams.q}
              categoryIds={categoryIds}
              locationId={searchParams.locationId}
              statusId={searchParams.statusId}
              advancedOpen={advancedOpen}
              advancedActive={Boolean(advancedQuery)}
              advRaw={searchParams.adv}
              totalLabel={<>{totalLabel}<InventoryQuantityTotal key={`${listReturnQuery}:${rows.map(row=>row.updatedAt).join(',')}`} filters={{...filters,q:searchParams.q}} adv={searchParams.adv} known={listResult?.totalQuantity}/></>}
            />
            {categories.some(category=>categoryIds.includes(category.id)&&category.name.normalize('NFKC').trim()==='入金待ち')&&
              <Suspense fallback={<p className="text-xs text-gray-500">未入金合計を読み込み中…</p>}><PendingPaymentSnapshot/></Suspense>}
        </div>
        <InventoryBulkControls categories={categories} locations={selectableLocations(locations)} customFieldDefs={customFieldDefs} />
        <InventoryListTools customFieldDefs={customFieldDefs} categories={categories} locations={locations} />
        {role === "ADMIN" && inventorySpeedProbeEnabled() && (
          <InventorySpeedProbeLink href={`/inventory/${SPEED_PROBE_INVENTORY_ID}`}
            endAt={process.env.INVENTORY_SPEED_PROBE_END_AT!} />
        )}
        {/*
          第六ラウンド§17-18(P0-4)で実機発見・修正: この行が常時
          `flex`(=flex-row)だったため、InventorySidebarのモバイル用
          トリガーバー(`md:hidden`の細い横長バーのつもり)が、
          flex-rowの兄弟要素(InventoryTable側の高さいっぱいの列)と
          並んだ結果、既定の`align-items: stretch`でその高さ
          (692px相当)いっぱいまで縦に引き伸ばされ、幅111px×高さ
          フル画面という縦長の帯になっていた——ユーザーが実iPhoneで
          見た「左ナビ/保管場所/カテゴリが大きすぎ、商品一覧が右へ
          押し出されている」の実際の原因はこれだった(overflow=0の
          Playwright E2Eではこの「幅は小さいが縦に伸び切って隣を圧迫
          する」形の不具合を検出できていなかった——第五ラウンドP1-Aの
          限界そのもの)。`md:flex-row`(デスクトップは従来通り横並び)
          `flex-col`(モバイルは縦積み——フィルターバーが上、一覧が下)
          で修正する。
        */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <InventorySidebar
            categories={categories}
            locations={selectableLocations(locations)}
            activeCategoryIds={categoryIds}
            activeLocationId={searchParams.locationId}
            q={searchParams.q}
            advanced={searchParams.advanced}
            adv={searchParams.adv}
            limit={limit !== 50 ? String(limit) : undefined}
          />
          {advancedOpen ? (
            <InventoryAdvancedSearchPanel key={searchParams.adv ?? "empty"} fieldDefs={fieldDefs} initialQuery={advancedQueryRaw} />
          ) : null}
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="min-h-0 flex-1">
              <InventoryTableWithPhotos
                salePeriodToday={sort.field === "salePeriod" ? todayJstDay() : undefined}
                photoRegistrationEnabled={Boolean(process.env.PHOTO_REGISTRATION_TABLE_NAME && process.env.PHOTO_REGISTRATION_INVENTORY_TABLE_NAME && process.env.PHOTO_REGISTRATION_BUCKET_NAME)}
                rows={rows}
                categories={categories}
                locations={selectableLocations(locations)}
                categoriesById={categoriesById}
                locationsById={locationsById}
                statusesById={statusesById}
                customFieldDefs={customFieldDefs}
                listReturnQuery={listReturnQuery}
              />
            </div>
            <InventoryPagination
              baseParams={baseParams}
              offset={offset}
              total={knownTotal}
              limit={limit}
              currentCount={rows.length}
              hasNext={hasNext}
            />
          </div>
        </div>
      </div>
    </DirectEditProvider>
  );
}
