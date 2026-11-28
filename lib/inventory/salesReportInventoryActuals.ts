/** User-provided actual month-end inventory totals from the 2026 sales report.
 * Only Jan–Sep are confirmed. Oct–Dec zeros are unfilled placeholders.
 * This reference never writes inventory snapshots or invents category details.
 */
export const salesReportInventoryActuals: Readonly<Record<string, number>> = {
  '2026-01': 6711234,
  '2026-02': 7363395,
  '2026-03': 9484320,
  '2026-04': 9525084,
  '2026-05': 9983077,
  '2026-06': 9152186,
  '2026-07': 10807872,
  '2026-08': 10051277,
  '2026-09': 11516163,
};

export function salesReportInventoryActual(month: string) {
  const total = salesReportInventoryActuals[month];
  if (total === undefined) return null;
  const [year, monthNumber] = month.split('-').map(Number);
  // UTC month boundary minus nine hours gives the final millisecond of the JST month.
  const asOf = new Date(Date.UTC(year, monthNumber, 1) - 9 * 3600_000 - 1).toISOString();
  return { status: 'ok' as const, total, asOf, source: '売上表の月末在庫金額', current: false };
}
