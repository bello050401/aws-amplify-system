import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {NodeNextRequest} from 'next/dist/server/base-http/node';
import {NextRequestAdapter} from 'next/dist/server/web/spec-extension/adapters/next-request';
import { createSalesRefreshHttp } from '../lib/inventory/salesRefreshHttp';

async function main() {
  let starts = 0, reads = 0;
  let session: { owner: string; role: string } | null = { owner: 'staff', role: 'EDITOR' };
  const deps = {
    session: async () => session,
    start: async () => { starts++; return { runId: '2026-12-06T01:00:00.000Z', state: 'pending' }; },
    read: async () => { reads++; return { state: 'pending' }; },
  };
  const web = createSalesRefreshHttp(deps), mobile = createSalesRefreshHttp({ ...deps, mobile: true });
  const request = (extra: Record<string, string> = {}, body?: string) => new Request('https://bello.example/api/inventory/sales-refresh', {
    method: 'POST', headers: { Origin: 'https://bello.example', 'X-Bello-Sales-Refresh': '1', ...extra }, ...(body === undefined ? {} : { body }),
  });
  const savedOrigin = process.env.BELLO_MOBILE_PUBLIC_ORIGIN;
  delete process.env.BELLO_MOBILE_PUBLIC_ORIGIN;
  try {
    session = null;
    assert.equal((await web(request())).status, 401);
    session = { owner: 'viewer', role: 'VIEWER' };
    assert.equal((await web(request())).status, 403);
    assert.equal((await web(new Request('https://bello.example/?runId=2026-12-06T01:00:00.000Z'))).status, 403);
    session = { owner: 'staff', role: 'EDITOR' };
    assert.equal((await web(request({ Origin: 'https://attacker.example' }))).status, 403);
    assert.equal((await web(request({ 'Sec-Fetch-Site': 'cross-site' }))).status, 403);
    assert.equal((await web(request({ 'X-Bello-Sales-Refresh': '' }))).status, 403);
    assert.equal((await web(new Request('https://bello.example/', { method: 'POST', headers: { 'X-Bello-Sales-Refresh': '1' } }))).status, 403);
    assert.equal((await web(request({}, '{"functionName":"arbitrary"}'))).status, 422);
    assert.equal(starts, 0);
    const accepted = await web(request());
    assert.equal(accepted.status, 202);
    assert.equal((await accepted.json()).state, 'pending');
    assert.equal(accepted.headers.get('cache-control'), 'private, no-store');
    assert.equal(starts, 1);
    // Node/Next supplies an empty stream even for fetch POST without a payload.
    const streamed=new Request('https://bello.example/',{method:'POST',headers:{Origin:'https://bello.example','X-Bello-Sales-Refresh':'1'},body:new ReadableStream({start(c){c.close();}}),duplex:'half'} as RequestInit);
    assert.notEqual(streamed.body,null);
    assert.equal((await web(streamed)).status,202);
    const raw=Readable.from([]) as unknown as import('node:http').IncomingMessage;
    raw.method='POST';raw.url='https://bello.example/api/inventory/sales-refresh';
    raw.headers={origin:'https://bello.example','x-bello-sales-refresh':'1','content-length':'0'};
    const adapted=NextRequestAdapter.fromNodeNextRequest(new NodeNextRequest(raw),new AbortController().signal);
    assert.notEqual(adapted.body,null);
    assert.equal((await web(adapted)).status,202);
    const native = () => new Request('https://bello.example/', { method: 'POST', headers: { 'X-Bello-Mobile': '1', 'X-Bello-Sales-Refresh': '1' } });
    assert.equal((await web(native())).status, 403);
    assert.equal((await mobile(native())).status, 202);
    assert.equal((await web(new Request('https://bello.example/?runId=invalid'))).status, 422);
    assert.equal((await web(new Request('https://bello.example/?runId=2026-12-06T01:00:00.000Z&table=evil'))).status, 422);
    assert.equal(reads, 0);
    assert.equal((await web(new Request('https://bello.example/?runId=2026-12-06T01:00:00.000Z'))).status, 200);
    assert.equal(reads, 1);
    process.env.BELLO_MOBILE_PUBLIC_ORIGIN = 'https://public.example';
    assert.equal((await web(request())).status, 403);
    assert.equal((await web(request({ Origin: 'https://public.example' }))).status, 202);
    const failure = createSalesRefreshHttp({ ...deps, start: async () => { throw Error('internal details'); } });
    const failed = await failure(request({ Origin: 'https://public.example' }));
    assert.equal(failed.status, 503);
    assert.match((await failed.json()).error, /再試行/);
    console.log('PASS sales refresh HTTP: verified-session gating, roles, browser/native origin, CSRF header, no resource input, accepted state, polling validation, private responses, invoke failure');
  } finally {
    if (savedOrigin === undefined) delete process.env.BELLO_MOBILE_PUBLIC_ORIGIN;
    else process.env.BELLO_MOBILE_PUBLIC_ORIGIN = savedOrigin;
  }
}
void main();
