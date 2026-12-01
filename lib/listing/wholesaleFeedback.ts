import type {WholesaleRow} from './wholesale';

export function wholesaleQuantityFeedback(row: WholesaleRow, quantity: number): string | null {
  const maximum = (row.quantity ?? 0) - (row.alreadyWholesale ? 1 : 0);
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > maximum) {
    return row.alreadyWholesale
      ? `設定済みの商品は一部分割のみです。1〜${maximum}点の整数を入力してください。`
      : `1〜${maximum}点の整数を入力してください。`;
  }
  return null;
}

export function wholesaleQuantityEffect(row: WholesaleRow, quantity: number): string {
  return quantity === row.quantity
    ? `全${quantity}点に「業者間」を追加`
    : `業者間 ${quantity}点・元の在庫 ${(row.quantity ?? 0) - quantity}点に分割`;
}
