/** Shared manual/scheduled lease. Keep longer than resource.ts's 120 second timeout. */
export const SALES_REFRESH_EXECUTION_LEASE_MS = 180_000;
export const SALES_REFRESH_QUEUE_LEASE_MS = 300_000;

export interface SalesRefreshRow {
  state?: string;
  runId?: string;
  requestId?: string;
  leaseOwner?: string;
  phase?: 'QUEUED' | 'EXECUTING' | 'FINISHED';
  leaseExpiresAt?: number;
  published?: boolean;
  publishedGeneration?: string | null;
  completedAt?: string | null;
  errorMessage?: string | null;
  [key: string]: unknown;
}
export interface SalesRefreshLease {
  runId: string;
  requestId: string;
  leaseOwner: string;
  startedAt: string;
  leaseExpiresAt: number;
}
export interface SalesRefreshStore {
  read(): Promise<SalesRefreshRow | null>;
  claim(lease: SalesRefreshLease, phase: 'QUEUED' | 'EXECUTING', now: number): Promise<boolean>;
  execute(runId: string, requestId: string, owner: string, now: number, expires: number): Promise<boolean>;
  finish(lease: Pick<SalesRefreshLease, 'runId' | 'requestId' | 'leaseOwner'>, phase: 'QUEUED' | 'EXECUTING', fields: Record<string, unknown>, now: number): Promise<boolean>;
}
export type SalesRefreshResult = { runId: string; state: 'pending' | 'success' | 'failed' | 'timeout'; message?: string; completedAt?: string };

export function salesRefreshResult(row: SalesRefreshRow | null, runId: string, now: number): SalesRefreshResult {
  if (!row || row.runId !== runId) return { runId, state: 'timeout', message: '更新状態を確認できません。もう一度更新してください。' };
  if (row.state === 'SUCCESS' && row.published === true && row.publishedGeneration === runId) {
    return { runId, state: 'success', ...(row.completedAt ? { completedAt: row.completedAt } : {}) };
  }
  if (row.state === 'FAILED' || row.state === 'SUCCESS') return { runId, state: 'failed', message: '売上の更新に失敗しました。もう一度お試しください。' };
  if (typeof row.leaseExpiresAt !== 'number' || row.leaseExpiresAt <= now) return { runId, state: 'timeout', message: '売上の更新が時間内に完了しませんでした。もう一度お試しください。' };
  return { runId, state: 'pending' };
}

export function createSalesRefreshService(deps: { store: SalesRefreshStore; invoke(event: { source: 'sales-refresh-manual'; runId: string; requestId: string }): Promise<void>; now?: () => number; requestId: () => string }) {
  const now = deps.now ?? Date.now;
  return {
    async start(): Promise<SalesRefreshResult> {
      const time = now();
      const existing = await deps.store.read();
      if (existing?.state === 'RUNNING' && Number(existing.leaseExpiresAt) > time && existing.runId) return salesRefreshResult(existing, existing.runId, time);
      const previous = Date.parse(existing?.runId ?? '');
      const runId = new Date(Number.isFinite(previous) ? Math.max(time, previous + 1) : time).toISOString();
      const requestId = deps.requestId();
      const lease = { runId, requestId, leaseOwner: requestId, startedAt: new Date(time).toISOString(), leaseExpiresAt: time + SALES_REFRESH_QUEUE_LEASE_MS };
      if (!await deps.store.claim(lease, 'QUEUED', time)) {
        const winner = await deps.store.read();
        if (!winner?.runId) throw new Error('Sales refresh lease is unavailable');
        return salesRefreshResult(winner, winner.runId, now());
      }
      try {
        await deps.invoke({ source: 'sales-refresh-manual', runId, requestId });
      } catch {
        // A transport error may follow acceptance; never overwrite an executing worker.
        await deps.store.finish(lease, 'QUEUED', { state: 'FAILED', completedAt: new Date(now()).toISOString(), errorMessage: 'Lambda invocation failed', published: false }, now());
        return salesRefreshResult(await deps.store.read(), runId, now());
      }
      return { runId, state: 'pending' };
    },
    async read(runId: string): Promise<SalesRefreshResult> {
      return salesRefreshResult(await deps.store.read(), runId, now());
    },
  };
}
