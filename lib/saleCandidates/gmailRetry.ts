export function gmailRetryDelay(value: string | null, now = Date.now()): number {
  if (!value) return 5000;
  const seconds = Number(value);
  const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - now;
  return Number.isFinite(delay) ? Math.max(1000, delay) : 5000;
}
export function gmailRateLimitError(retryAfterMs: number) {
  return Object.assign(Error('GMAIL_RATE_LIMIT'), { retryAfterMs });
}
export function gmailCooldown(error: unknown, failures: number, now = Date.now()) {
  if (!(error instanceof Error) || error.message !== 'GMAIL_RATE_LIMIT') return 0;
  const supplied = Number((error as Error & {retryAfterMs?: number}).retryAfterMs);
  return now + Math.max(Number.isFinite(supplied) ? supplied : 0, Math.min(60000, 5000 * 2 ** Math.min(failures, 4)));
}
export function automaticGmailWait(delay: number, attempts: number, waited: number) {
  return attempts < 5 && delay > 0 && waited + delay <= 120000;
}
