import { randomUUID } from 'node:crypto';
import { SALES_REFRESH_EXECUTION_LEASE_MS, type SalesRefreshLease, type SalesRefreshStore } from './salesRefreshService';

/** Manual delivery retries and the timer compete for the same conditional lease. */
export async function beginSalesRefreshExecution(store: SalesRefreshStore, event: unknown, now = Date.now()): Promise<SalesRefreshLease | null> {
  const owner = randomUUID();
  const startedAt = new Date(now).toISOString();
  const leaseExpiresAt = now + SALES_REFRESH_EXECUTION_LEASE_MS;
  if (event && typeof event === 'object' && 'source' in event && event.source === 'sales-refresh-manual') {
    const { runId, requestId } = event as Record<string, unknown>;
    if (typeof runId !== 'string' || !Number.isFinite(Date.parse(runId)) || typeof requestId !== 'string' || !/^[a-f\d-]{36}$/i.test(requestId)) throw new Error('Invalid manual sales refresh request');
    if (!await store.execute(runId, requestId, owner, now, leaseExpiresAt)) return null;
    return { runId, requestId, leaseOwner: owner, startedAt, leaseExpiresAt };
  }
  const previous = await store.read();
  const previousTime = Date.parse(previous?.runId ?? '');
  const runId = new Date(Number.isFinite(previousTime) ? Math.max(now, previousTime + 1) : now).toISOString();
  const lease = { runId, requestId: owner, leaseOwner: owner, startedAt, leaseExpiresAt };
  return await store.claim(lease, 'EXECUTING', now) ? lease : null;
}
