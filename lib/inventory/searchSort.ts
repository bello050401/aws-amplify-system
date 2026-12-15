import type { SearchFieldDef } from "./advancedSearch";
import {productDateValue} from './productDates';
import {saleStartDay} from './salePeriod';

export interface InventorySort { field: string; direction: "asc" | "desc" }
export const DEFAULT_INVENTORY_SORT: InventorySort = { field: "updatedAt", direction: "desc" };
export const INVENTORY_SORT_OPTIONS = [
  {value:"updatedAt",label:"更新日"}, {value:"createdAt",label:"作成日"},
  {value:"name",label:"物品名"}, {value:"displayId",label:"在庫ID"},
  {value:"sku",label:"管理番号"}, {value:"quantity",label:"数量"},
  {value:"purchasePrice",label:"購入価格"}, {value:"plannedSalePrice",label:"販売予定価格"},
  {value:"salePrice",label:"販売価格"},
  {value:"salePeriod",label:"販売期間"},
] as const;
export function parseInventoryListSort(field?: string, direction?: string): InventorySort {
  return {field: INVENTORY_SORT_OPTIONS.some(o => o.value === field) ? field! : "updatedAt",
    direction: direction === "asc" ? "asc" : "desc"};
}
const collator = new Intl.Collator("ja", { numeric: true, sensitivity: "base" });

/** Sort the entire matching set before pagination. Master IDs sort by visible names. */
export function inventoryComparator(sort: InventorySort, fields: Map<string, SearchFieldDef>) {
  const def = fields.get(sort.field);
  const labels = new Map(def?.options?.map(option => [option.value, option.label]) ?? []);
  const value = (row: Record<string, unknown>) => {
    // Today's constant cancels when comparing elapsed calendar days.
    if (sort.field === "salePeriod") {
      const day = saleStartDay(row.saleStartDate);
      return day === null ? null : -day;
    }
    const raw = sort.field === "quantity" && row.quantityUnset === true ? null : sort.field.startsWith("cf:") ? (row.customFields as Record<string, unknown> | null)?.[sort.field.slice(3)] : productDateValue(row,sort.field);
    return labels.get(String(raw)) ?? raw;
  };
  return (a: Record<string, unknown>, b: Record<string, unknown>): number => {
    const av = value(a), bv = value(b);
    const aEmpty = av == null || av === "", bEmpty = bv == null || bv === "";
    if (aEmpty !== bEmpty) return aEmpty ? 1 : -1;
    const compared = (def?.valueType === "number" || sort.field === "salePeriod") && !aEmpty ? Number(av) - Number(bv) : collator.compare(String(av ?? ""), String(bv ?? ""));
    const direction = sort.direction === "asc" ? 1 : -1;
    if (Number.isFinite(compared) && compared !== 0) return compared * direction;
    // ZAICO uses the same direction for inventory IDs when product dates tie.
    // Old imports often share midnight timestamps, so this also defines pages.
    const dateTie = sort.field === 'createdAt' || sort.field === 'updatedAt';
    return collator.compare(String(a.sourceInventoryId ?? a.id), String(b.sourceInventoryId ?? b.id)) * (dateTie ? direction : -1) || 0;
  };
}
