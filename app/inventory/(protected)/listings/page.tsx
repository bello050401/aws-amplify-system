import { Suspense } from "react";
import Link from "next/link";
import { canEditInventory, getInventoryRole } from "@/lib/amplify/requireInventoryUser";
import { InventoryHeader } from "../../InventoryHeader";
import { ListingsOverviewData } from "./ListingsOverviewData";
import { ListingsOverviewSkeleton } from "./ListingsOverviewSkeleton";

export const metadata = { title: "EC出品 | BELLO 在庫管理" };

/**
 * BELLO統合改修 master指示書(2026-08-29統合改修版) §14/§15/§16:
 * 在庫一覧ベースのEC出品管理画面。左サイドバーの「EC出品」(売上の直下、
 * InventoryNavRail.tsx参照)から遷移する、横断的な一覧画面 —
 * 商品詳細画面の既存「EC出品」リンク(/inventory/[id]/listing、1商品
 * 単位の編集画面)はこの追加後も変更・削除していない(Q4/Q12/Q13で
 * 明示的に要求されている「両方残す」)。
 *
 * 「eコンビニ」等の他社出品管理ツールは、あくまでUI設計の"コンセプト"
 * (商品中心・一括操作・外部ID/状態の可視化・詳細画面への深いリンク)
 * だけを参考にしている — UI/デザイン/コードは一切参照・コピーして
 * いない(spec: 「コンセプトだけを参考にし、UI/デザイン/コードは
 * コピーしない」)。
 *
 * データ取得はServer Component側で一括して行い(ListingsOverviewData.tsx
 * 経由でlib/listing/service.tsのlistListingsOverview、Inventory全件と
 * ChannelListing/ListingDraftをメモリ上でjoinする)、検索・絞り込み・
 * 選択状態はクライアント側(ListingsOverviewTable)で完結させる —
 * この画面の想定規模(Inventory全体、既存のSEARCH_MAX_SCAN_ITEMSと同じ
 * 上限)であれば、専用の検索基盤やサーバー側ページングは過剰設計になる
 * という、このアプリ全体で一貫した判断(ただしテーブルへの実DOM描画
 * 自体はページングする — ListingsOverviewTable.tsx参照)。
 *
 * 権限: 閲覧はADMIN/EDITOR/VIEWERいずれも可(既存の商品詳細のEC出品
 * リンクと同じ閲覧権限モデル)。一括下書き作成の書き込みだけADMIN/EDITOR
 * 限定(app/actions/listing.tsのbulkCreateListingDraftsAction — VIEWER
 * が呼んでもServer Action側で拒否される)。
 *
 * EC一覧P1 レビュー補正(2026-09-13): 以前はこのServer Component自体が
 * listListingsOverviewActionをawaitしていたため、ヘッダー・案内文まで
 * 一覧データの取得完了(または失敗)を待たされていた——取得が遅い/
 * 失敗すると、ヘッダーごと真っ白のまま固まって見える・またはページ
 * 全体がapp/inventory/error.tsxの汎用エラーに差し替わる、の両方の
 * 実害があった。ヘッダー・案内文はここで即座に返し、一覧データ本体
 * だけを<Suspense>で分離する(app/inventory/(protected)/[id]/page.tsx
 * の更新履歴セクションと同じパターン)。
 */
export default async function ListingsOverviewPage() {
  const role = await getInventoryRole();
  if (!role) return null; // parent layout already redirects signed-out/unauthorized users

  return (
    <div className="flex h-full flex-col">
      <InventoryHeader role={role} center={<h1 className="text-base font-bold text-gray-900">EC出品</h1>} />
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        <div className="mb-4 flex flex-wrap justify-end gap-2"><Link href="/inventory/listings/markdown" className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-900">値下げ一覧を開く</Link><Link href="/inventory/listings/wholesale" className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-900">業販一覧を開く</Link></div>
        <Suspense fallback={<ListingsOverviewSkeleton canEdit={canEditInventory(role)} />}>
          <ListingsOverviewData canEdit={canEditInventory(role)} />
        </Suspense>
      </div>
    </div>
  );
}
