'use client';

import {useEffect, useRef, useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {waitForSalesRefresh} from '@/lib/inventory/salesRefreshClient';

export function SalesRecalculateButton() {
  const router = useRouter();
  const flight = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [updating, startTransition] = useTransition();
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => () => { flight.current?.abort(); }, []);

  async function recalculate() {
    if (flight.current) return;
    const controller = new AbortController();
    flight.current = controller;
    setBusy(true); setFailed(false); setMessage('');
    try {
      await waitForSalesRefresh({url: '/api/inventory/sales-refresh', signal: controller.signal});
      if (controller.signal.aborted) return;
      startTransition(() => router.refresh());
      setMessage('再集計が完了しました。');
    } catch (error) {
      if (!controller.signal.aborted) { setFailed(true); setMessage(error instanceof Error ? error.message : '再集計を確認できませんでした。もう一度お試しください。'); }
    } finally {
      if (flight.current === controller) flight.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return <div className="mb-3 flex flex-wrap items-center gap-2">
    <button type="button" disabled={busy || updating} onClick={() => void recalculate()}
      className="border border-gray-300 px-3 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50 disabled:cursor-wait disabled:opacity-50">
      {busy || updating ? '集計中' : '再集計'}
    </button>
    <p role={failed ? 'alert' : 'status'} className={`text-xs ${failed ? 'text-red-600' : 'text-gray-500'}`}>
      {busy ? '集計が完了するまで、表示中の売上をご確認いただけます。' : message}
    </p>
  </div>;
}
