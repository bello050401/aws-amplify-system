"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { PhotoRegistrationBadgeState } from "@/app/actions/photoRegistration";
import { readPhotoPreview } from "@/lib/photoRegistration/previewClient";
import { BelloLogo } from "./BelloLogo";
import { useUnsavedChanges } from "./UnsavedChangesProvider";

/**
 * Thin fixed icon rail (spec §18) — the left-most of the three layers
 * (rail → filter sidebar → main area, spec §17). 在庫一覧 and 設定 are
 * wired up; navigation only includes available features.
 * 入庫/出庫/棚卸/受注管理/発注管理 were deliberately removed rather than
 * kept as placeholders — BELLO doesn't use them, and this system is meant
 * to stay a focused "登録する→探す→見る→編集する" tool, not grow
 * ERP/WMS-shaped scaffolding nobody's asked for. Re-adding any of them
 * later is a one-line change here, not a structural one. A disabled item
 * has no href and a title tooltip explaining why, rather than a dead link.
 *
 * A Client Component (not the plain Server Component it used to be)
 * because "which item is current" now needs the actual route
 * (usePathname) — /inventory/settings is a sibling of /inventory itself
 * under the same shared (protected) layout, so a single hardcoded
 * `current="inventory"` passed down from that layout could never tell
 * the two apart.
 */
// BELLO統合業務OS指示書(2026-08-30) §70-72: MobileBottomNav.tsx(モバイル
// 用ボトムナビ)と共有する — 「在庫一覧/売上/EC出品/メッセージ/設定」の
// 並び順・href・enabledはデスクトップ用rail/モバイル用bottom navで
// 絶対に食い違ってはいけない一次情報なので、1箇所にのみ定義する。
export const NAV_ITEMS = [
  { key: "inventory", label: "在庫一覧", href: "/inventory", enabled: true },
  // 画像登録Phase 1 Web境界: 未登録の撮影バッチ一覧・詳細・Web追加upload・
  // 在庫への紐付けへの入口。badgeは未登録バッチ件数(usePhotoRegistrationBadge)。
  { key: "photo-registration", label: "画像登録", href: "/inventory/photo-registration", enabled: true },
  // 夜間開発指示書 §12: 在庫一覧/売上/設定という主要構成。
  { key: "sales", label: "経営分析", href: "/inventory/management", enabled: true },
  { key: "sale-candidates", label: "売却管理", href: "/inventory/sale-candidates", enabled: true },
  // BELLO統合改修 master指示書(2026-08-29統合改修版) §14: 「EC出品」を
  // 売上の直下へ追加 — 在庫詳細画面の既存「EC出品」リンク
  // (/inventory/[id]/listing、1商品単位)はこの変更後も残したまま
  // (Q4/Q12/Q13で明示的に要求されている)、こちらは横断的な一覧
  // ベースの管理画面(/inventory/listings、app/inventory/(protected)/
  // listings/page.tsx)への入口。
  { key: "listings", label: "EC出品", href: "/inventory/listings", enabled: true },
  { key: "outbound", label: "出庫", href: "/inventory/outbound", enabled: true },
  // BELLO統合業務OS指示書(2026-08-30) §38: 「メッセージ」をEC出品の
  // 直下へ追加。
  { key: "documents", label: "請求書発行", href: "/inventory/documents", enabled: true },
  { key: "messages", label: "AIオフィス", href: "/inventory/messages", enabled: true },
  { key: "settings", label: "設定", href: "/inventory/settings", enabled: true },
] as const;

/**
 * The PC website always retains its navigation rail. The dedicated iPhone
 * app owns its own navigation and does not render this component.
 */
/**
 * 主要ナビはhoverした時点で次の画面を先読みする（指示書§17）。
 *
 * このrailは未保存変更のガードのため<Link>ではなくbuttonで作られている。
 * その副作用として、App Routerが<Link>へ自動で行うprefetchが**一切
 * 効いていなかった** —— 毎回の遷移がサーバー往復の丸ごと待ちになる。
 * 押す直前のhoverで先読みしておけば、実際に押したときには手元にある。
 *
 * 一覧400行の詳細リンクを一斉に先読みするような真似はしない（§17の
 * 「悪い候補」）。ここで先読みするのは、サイドバーの主要5ルートだけ。
 */
/**
 * 「画像登録」のbadge(未登録バッチ件数)。AWS未接続(fail closed)の間は
 * getPhotoRegistrationBadgeActionがnullを返し、badgeは静かに非表示のまま
 * になる — 読み込み失敗をエラー表示で出さない(他の主要ナビ項目の描画を
 * 妨げないため)。InventoryNavRail/MobileBottomNavの両方が同じhookを使い、
 * デスクトップ/モバイルでbadge件数が食い違わないようにする。
 */
export function usePhotoRegistrationBadge(): PhotoRegistrationBadgeState | null {
  const [badge, setBadge] = useState<PhotoRegistrationBadgeState | null>(null);
  useEffect(() => {
    let cancelled = false;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    let controller: AbortController | null = null;
    const refreshBadge = () => {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      const timeout = setTimeout(() => request.abort(), 12000);
      readPhotoPreview<PhotoRegistrationBadgeState | null>(new URLSearchParams({badge: '1'}), request.signal)
        .then((result) => {
          if (!cancelled && !request.signal.aborted) setBadge(result);
        })
        .catch(() => {
          if (!cancelled && !request.signal.aborted) setBadge(null);
        }).finally(() => clearTimeout(timeout));
    };
    const onBatchChanged = () => {
      setBadge((current) => current ? { ...current, count: Math.max(0, current.count - 1) } : current);
      if (refreshTimer) clearTimeout(refreshTimer);
      // GSI1 is eventually consistent; reconcile after its index has caught up.
      refreshTimer = setTimeout(refreshBadge, 1500);
    };
    refreshBadge();
    window.addEventListener("bello:photo-batches-changed", onBatchChanged);
    return () => {
      cancelled = true;
      controller?.abort();
      if (refreshTimer) clearTimeout(refreshTimer);
      window.removeEventListener("bello:photo-batches-changed", onBatchChanged);
    };
  }, []);
  return badge;
}

export function InventoryNavRail({editor=false,canIssueDocuments=false}:{editor?:boolean;canIssueDocuments?:boolean}) {
  const pathname = usePathname();
  const { guardedNavigate } = useUnsavedChanges();
  const router = useRouter();
  const photoRegistrationBadge = usePhotoRegistrationBadge();
  // 同じルートを何度も先読みしない。hoverのたびにリクエストを出すと、
  // 先読みが目的の「待ち時間を減らす」の逆に働く。
  const prefetchedRef = useRef<Set<string>>(new Set());
  const prefetch = (href: string) => {
    if (prefetchedRef.current.has(href)) return;
    prefetchedRef.current.add(href);
    router.prefetch(href);
  };

  return (
    // No border-r on this outer element — the vertical nav-rail divider
    // starts below the header row (on the <ul> below), never alongside
    // the logo. A border-r running the full height here would cross the
    // header's own border-b right at the logo's corner, producing the
    // "十字に罫線が交差する" look the header redesign explicitly avoids
    // (see InventoryHeader.tsx's file comment for the full picture).
    <nav aria-label="PC版主要ナビゲーション" className="flex w-16 shrink-0 flex-col bg-white">
      {/* Brand area — the icon itself already carries the "BELLO SYSTEM"
          wordmark, so it's the whole brand mark here now, not an icon
          plus a separate redundant "BELLO" label beside it. `overflow-hidden`
          guards against an unusually wide real logo file — the rail itself
          stays exactly `w-16` no matter what: if the real file's aspect
          ratio would render wider than that at 72px tall, it's cropped
          right here rather than widening the rail or shifting the nav
          items below.
          Height is the shared --inventory-header-height token, not
          padding-driven auto height — this is what lets this block's
          bottom border land on exactly the same Y as InventoryHeader's
          own border-b elsewhere in the row (see that file's comment);
          the value itself is unchanged from what this block always
          rendered at (72px logo + existing py-3 padding), so the logo's
          own size/position is not affected. */}
      {/* H/I: ロゴ = 在庫一覧へのホーム導線。未保存変更ガード
          (UnsavedChangesProvider) を経由するbuttonであって、素の
          <Link>ではない — dirtyな新規登録/編集フォームを開いたまま
          クリックしても、確認なしに変更を失わないようにするため。 */}
      <button
        type="button"
        onClick={() => guardedNavigate("/inventory")}
        onMouseEnter={() => prefetch("/inventory")}
        onFocus={() => prefetch("/inventory")}
        className="flex h-[var(--inventory-header-height)] items-center justify-center overflow-hidden border-b border-gray-200 px-2"
        title="在庫一覧へ戻る"
      >
        <BelloLogo variant="sidebar" />
      </button>
      <ul className="flex flex-1 flex-col border-r border-gray-200 py-1">
        {NAV_ITEMS.filter(item=>item.key==='inventory'||canIssueDocuments||(editor&&['listings','photo-registration'].includes(item.key))).map((item) => {
          // /inventory itself must not read as "current" for every
          // /inventory/* route (it would otherwise match /inventory/settings
          // too, via a naive prefix check) — it's current only on an exact
          // match; 設定 is current for /inventory/settings and anything
          // nested under it.
          const isCurrent = item.href != null && (item.href === "/inventory" ? pathname === "/inventory" : pathname?.startsWith(item.href) || (item.key === 'sales' && pathname?.startsWith('/inventory/sales')));
          // 統合改善指示書 §10: 10px は他の一覧UI(検索/サイドバーの保
          // 管場所・カテゴリ等、多くがtext-[12px]/[13px])と比べて明ら
          // かに小さく見えていた — w-16の密度を崩さない範囲で11pxへ。
          const className = [
            "flex flex-col items-center gap-0.5 px-1 py-2.5 text-center text-[11px] leading-tight",
            isCurrent
              ? "border-l-2 border-gray-900 bg-gray-100 font-bold text-gray-900"
              : item.enabled
                ? "border-l-2 border-transparent text-gray-600 hover:bg-gray-50"
                : "border-l-2 border-transparent text-gray-300",
          ].join(" ");
          const href = item.href;
          return (
            <li key={item.key}>
              <button
                type="button"
                onClick={() => guardedNavigate(href)}
                onMouseEnter={() => prefetch(href)}
                onFocus={() => prefetch(href)}
                className={`w-full ${className}`}
              >
                <span className="relative inline-flex">
                  {item.key === "documents" ? <span>請求書<br/>発行</span> : item.label}
                  {item.key === "photo-registration" && photoRegistrationBadge && photoRegistrationBadge.count > 0 ? (
                    <span
                      aria-label={`未登録の画像登録バッチが${photoRegistrationBadge.hasMore ? "99件以上" : `${photoRegistrationBadge.count}件`}あります`}
                      className="absolute -right-3 -top-2 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[9px] font-bold leading-none text-white"
                    >
                      {photoRegistrationBadge.hasMore ? "99+" : photoRegistrationBadge.count}
                    </span>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
