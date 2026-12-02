import "server-only";
import { inventoryAuthMode, serverDataClient } from "@/lib/amplify/dataClient";
import { listAllMasterEntries, normalizeMasterName, type MasterModelName } from "./masters";

/**
 * Initial values requested for BELLO's own operation (Phase B spec) —
 * additive-only seeding: only a name that ISN'T already present (active
 * OR inactive — an ADMIN who deliberately deactivated or renamed one of
 * these must never have it silently reappear) gets created. Never
 * overwrites or deletes anything already in the table. Safe to call
 * every time the settings page loads.
 */
const CATEGORY_SEED = [
  "補修待ち",
  "撮影待ち",
  "出品待ち",
  "販売中",
  "売り切れ",
  "入金待ち",
  "出荷指示済",
  "発送完了",
  "保留",
  "リース/コーディネート",
  "事務所備品",
  "業者間",
  "川越移動予定",
  "破棄",
  "無償提供",
  "複数在庫 未出品",
  "五十嵐さん",
  "市川確認",
  "大原確認",
] as const;

const LOCATION_SEED = ["所沢事務所", "イエローテイル川越", "所沢プラス倉庫", "大原自宅", "市川自宅"] as const;

/** 夜間開発指示書 §10で追加。家具・什器の在庫でよく使う単位の初期候補 — Category/Locationと同じ追加専用シード(既存値は変更/削除しない)。 */
const UNIT_SEED = ["個", "点", "台", "脚", "客", "組"] as const;

async function seedModel(model: MasterModelName, names: readonly string[]): Promise<void> {
  const existing = await listAllMasterEntries(model);
  // Matched by normalized name (see normalizeMasterName), not exact
  // string equality — otherwise re-running this after someone manually
  // entered "破棄　" (full-width trailing space) would seed a second,
  // effectively-identical "破棄" right next to it.
  const existingNormalized = new Set(existing.map((e) => normalizeMasterName(e.name)));
  // A deployment may precede the explicit master rename. Treat the legacy
  // category as the same seed so opening settings cannot create a duplicate.
  if (model === "Category" && existingNormalized.has(normalizeMasterName("コーディネート用"))) {
    existingNormalized.add(normalizeMasterName("リース/コーディネート"));
  }
  const missing = names.filter((n) => !existingNormalized.has(normalizeMasterName(n)));
  if (missing.length === 0) return;

  let nextSortOrder = existing.length === 0 ? 0 : Math.max(...existing.map((e) => e.sortOrder)) + 1;
  for (const name of missing) {
    // バグ修正(夜間開発): この分岐が元々Category/Locationの2値のみを
    // 想定したif/elseだったため、Unit追加時にelse側(Location.create)
    // へ誤って落ちて、単位の種シードがLocationマスタへ紛れ込むバグが
    // あった。3値それぞれ明示的に分岐する。
    if (model === "Category") {
      await serverDataClient.models.Category.create({ name, sortOrder: nextSortOrder, isActive: true }, inventoryAuthMode);
    } else if (model === "Location") {
      await serverDataClient.models.Location.create({ name, sortOrder: nextSortOrder, isActive: true }, inventoryAuthMode);
    } else {
      try {
        await serverDataClient.models.UnitMaster.create({ name, sortOrder: nextSortOrder, isActive: true }, inventoryAuthMode);
      } catch (err) {
        // UnitMasterがまだAWS側にデプロイされていない場合、ここで初め
        // て失敗が起こり得る — Category/Locationのシードや設定画面全体
        // を巻き込んで失敗させない(lib/inventory/masters.tsの
        // listAllMasterEntriesの同種ガードと合わせる)。
        console.warn("[seedModel] UnitMasterの作成に失敗しました(AWS側の再デプロイが未実施の可能性があります):", err);
      }
    }
    nextSortOrder += 1;
  }
}

/** Called once from the settings page (ADMIN view only — see app/actions/masters.ts) so first-time setup needs no separate migration step. A no-op on every call after the first. */
export async function seedInventoryMasters(): Promise<void> {
  await Promise.all([seedModel("Category", CATEGORY_SEED), seedModel("Location", LOCATION_SEED), seedModel("Unit", UNIT_SEED)]);
}
