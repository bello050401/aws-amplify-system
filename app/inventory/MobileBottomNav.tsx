"use client";

import { usePathname } from "next/navigation";
import { NAV_ITEMS, usePhotoRegistrationBadge } from "./InventoryNavRail";
import { useUnsavedChanges } from "./UnsavedChangesProvider";

/**
 * BELLO統合業務OS指示書(2026-08-30) §70-72: モバイル幅(`md`未満)専用の
 * 固定ボトムナビ。InventoryNavRail.tsxと同じNAV_ITEMS/現在地判定/
 * 未保存変更ガード(guardedNavigate)ロジックを共有し、表示形だけを
 * 縦アイコンrail→横並びボトムバーへ変える(ハンバーガーメニューでは
 * なくボトムナビを選んだ理由: 主要項目が5個のみで、階層メニューを
 * 開閉する分の手間よりワンタップで切り替えられる方がBELLOの実運用
 * (スタッフが在庫一覧⇄EC出品⇄メッセージを頻繁に往復する)に合う)。
 *
 * デスクトップと同じ主要項目(画像登録Phase 1 Web境界の追加分を含む)を表示する。
 */
export function MobileBottomNav({editor=false,canIssueDocuments=false}:{editor?:boolean;canIssueDocuments?:boolean}) {
  const pathname = usePathname();
  const { guardedNavigate } = useUnsavedChanges();
  const photoRegistrationBadge = usePhotoRegistrationBadge();

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 flex border-t border-gray-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
      aria-label="主要ナビゲーション"
    >
      {NAV_ITEMS.filter(item=>item.key==='inventory'||canIssueDocuments||(editor&&['listings','photo-registration'].includes(item.key))).map((item) => {
        const isCurrent = item.href != null && (item.href === "/inventory" ? pathname === "/inventory" : pathname?.startsWith(item.href));
        const className = [
          "flex flex-1 flex-col items-center justify-center gap-0.5 px-1 py-2 text-center text-[10px] leading-tight",
          isCurrent ? "font-bold text-gray-900" : item.enabled ? "text-gray-500" : "text-gray-300",
        ].join(" ");
        const href = item.href;
        return (
          <button key={item.key} type="button" onClick={() => guardedNavigate(href)} className={className}>
            <span className="relative inline-flex">
              {item.label}
              {item.key === "photo-registration" && photoRegistrationBadge && photoRegistrationBadge.count > 0 ? (
                <span
                  aria-label={`未登録の画像登録バッチが${photoRegistrationBadge.hasMore ? "99件以上" : `${photoRegistrationBadge.count}件`}あります`}
                  className="absolute -right-3 -top-1.5 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-red-600 px-1 text-[8px] font-bold leading-none text-white"
                >
                  {photoRegistrationBadge.hasMore ? "99+" : photoRegistrationBadge.count}
                </span>
              ) : null}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
