/** Browser/native client: only a durably published generation counts as success. */
export interface SalesRefreshStatus {
  runId: string;
  state: 'pending' | 'success' | 'failed' | 'timeout';
  message?: string;
  completedAt?: string;
}

export const SALES_REFRESH_RETRY = '表示中の売上はそのままです。通信状態を確認して、しばらくしてから「再集計」をお試しください。';
export const SALES_REFRESH_TIMEOUT = `集計の完了を確認できませんでした。${SALES_REFRESH_RETRY}`;

interface RefreshOptions {
  url: string;
  fetcher?: typeof fetch;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
  requestTimeoutMs?: number;
  pollIntervalMs?: number;
}

export async function waitForSalesRefresh(options: RefreshOptions): Promise<SalesRefreshStatus> {
  const fetcher = options.fetcher ?? fetch;
  const deadline = Date.now() + (options.timeoutMs ?? 12 * 60 * 1000);
  const interval = options.pollIntervalMs ?? 2000;
  let runId: string | undefined;
  const checkCancelled = () => {
    if (options.signal?.aborted) throw new Error(`再集計の確認を中断しました。${SALES_REFRESH_RETRY}`);
    if (Date.now() >= deadline) throw new Error(SALES_REFRESH_TIMEOUT);
  };
  while (true) {
    checkCancelled();
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancel: (() => void) | undefined;
    try {
      const interrupted = new Promise<never>((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(new Error(SALES_REFRESH_TIMEOUT)); },
          Math.min(options.requestTimeoutMs ?? 30000, Math.max(1, deadline - Date.now())));
        cancel = () => { controller.abort(); reject(new Error(`再集計の確認を中断しました。${SALES_REFRESH_RETRY}`)); };
        options.signal?.addEventListener('abort', cancel, {once: true});
      });
      const request = async () => {
        const response = await fetcher(runId ? `${options.url}?runId=${encodeURIComponent(runId)}` : options.url, {
          method: runId ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
          headers: {Accept: 'application/json', ...options.headers, 'X-Bello-Sales-Refresh': '1'}, signal: controller.signal,
        });
        if (!response.ok) {
          if (response.status === 401 || response.status === 403) throw new Error(`ログイン状態と再集計の権限を確認してください。${SALES_REFRESH_RETRY}`);
          throw new Error(`再集計を確認できませんでした。${SALES_REFRESH_RETRY}`);
        }
        return await response.json() as SalesRefreshStatus;
      };
      const status = await Promise.race([request(), interrupted]);
      checkCancelled();
      if (!status || typeof status.runId !== 'string' || !status.runId ||
          (runId && status.runId !== runId) || !['pending', 'success', 'failed', 'timeout'].includes(status.state)) {
        throw new Error(`再集計の応答を確認できませんでした。${SALES_REFRESH_RETRY}`);
      }
      runId = status.runId;
      if (status.state === 'success') return status;
      if (status.state === 'failed') throw new Error(`再集計に失敗しました。${SALES_REFRESH_RETRY}`);
      if (status.state === 'timeout') throw new Error(SALES_REFRESH_TIMEOUT);
    } catch (error) {
      if (error instanceof Error && error.message.includes(SALES_REFRESH_RETRY)) throw error;
      throw new Error(`再集計を確認できませんでした。${SALES_REFRESH_RETRY}`);
    } finally {
      clearTimeout(timer);
      if (cancel) options.signal?.removeEventListener('abort', cancel);
    }
    await new Promise<void>(resolve => {
      const finish = () => { clearTimeout(pause); options.signal?.removeEventListener('abort', finish); resolve(); };
      const pause = setTimeout(finish, Math.min(interval, Math.max(1, deadline - Date.now())));
      options.signal?.addEventListener('abort', finish, {once: true});
      if (options.signal?.aborted) finish();
    });
  }
}
