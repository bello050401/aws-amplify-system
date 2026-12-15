const DAY_MS = 86_400_000;

/** AWSDate is a calendar date, never a timestamp or the host's local timezone. */
export function saleStartDay(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) return null;
  return timestamp / DAY_MS;
}

export function todayJstDay(now: Date = new Date()): number {
  return Math.floor((now.getTime() + 9 * 3_600_000) / DAY_MS);
}

export function salePeriodDays(value: unknown, today: number): number | null {
  const start = saleStartDay(value);
  return start === null ? null : today - start;
}
