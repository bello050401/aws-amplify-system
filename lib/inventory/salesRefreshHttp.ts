import { isOutboundRequestOriginAllowed } from '@/lib/outbound/requestOrigin';

type Session = { owner: string; role: string };
interface Dependencies {
  session: () => Promise<Session | null>;
  start: () => Promise<unknown>;
  read: (runId: string) => Promise<unknown>;
  mobile?: boolean;
}
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' };
const reply = (value: unknown, status = 200) => Response.json(value, { status, headers });

async function hasBodyBytes(request: Request): Promise<boolean> {
  if (!request.body) return false;
  const reader = request.body.getReader();
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) return false;
      if (part.value.byteLength) { await reader.cancel(); return true; }
    }
  } finally { reader.releaseLock(); }
}

/** Both entry points share authorization and never accept AWS resource inputs. */
export function createSalesRefreshHttp(deps: Dependencies) {
  return async (request: Request): Promise<Response> => {
    const session = await deps.session();
    if (!session) return reply({ error: 'ログインと利用権限を確認してから再試行してください。' }, 401);
    if (!['ADMIN', 'EDITOR'].includes(session.role)) return reply({ error: '再集計する権限がありません。' }, 403);
    if (request.method === 'POST') {
      const native = deps.mobile && request.headers.get('x-bello-mobile') === '1' &&
        !request.headers.has('origin') && !request.headers.has('sec-fetch-site');
      if (request.headers.get('x-bello-sales-refresh') !== '1' ||
          request.headers.get('sec-fetch-site') === 'cross-site' ||
          (!native && !isOutboundRequestOriginAllowed(request))) {
        return reply({ error: '送信元を確認できません。画面を開き直して再試行してください。' }, 403);
      }
      // This operation has no input. Reject bodies instead of accepting targets/options.
      if (new URL(request.url).search || await hasBodyBytes(request)) return reply({ error: '再集計の入力内容を確認してください。' }, 422);
      try { return reply({ ...await deps.start() as object, owner: session.owner }, 202); }
      catch { return reply({ error: '再集計を開始できませんでした。少し待ってから再試行してください。' }, 503); }
    }
    if (request.method === 'GET') {
      const params = new URL(request.url).searchParams;
      const runId = params.get('runId');
      if (params.size !== 1 || !runId || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(runId) || !Number.isFinite(Date.parse(runId))) {
        return reply({ error: '集計の受付番号を確認してください。' }, 422);
      }
      try { return reply({ ...await deps.read(runId) as object, owner: session.owner }); }
      catch { return reply({ error: '集計状況を確認できません。少し待ってから再試行してください。' }, 503); }
    }
    return reply({ error: '許可されていない操作です。' }, 405);
  };
}
