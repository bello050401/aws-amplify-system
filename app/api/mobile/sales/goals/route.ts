import { NextResponse } from 'next/server';
import { requireMobileFeature } from '@/lib/mobile/session';
import { inventoryVerifiedReadSession } from '@/lib/inventory/mutationSession';
import { inventoryDdb, inventoryTable } from '@/lib/inventory/categoryPersistence';
import { createMonthlyGoalsStore } from '@/lib/inventory/monthlyGoalsStore';
import { validGoalMonth, type MonthlyGoals } from '@/lib/inventory/monthlyGoals';
import { catalogJsonBody, requireCatalogMutationOrigin } from '@/lib/inventory/partnerCatalog/request';
import { isE2EFixtureModeActive } from '@/lib/inventory/e2eFixtures';
import { getAnalysisAccess } from '@/lib/inventory/analysis/server';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };
async function access() {
  if (isE2EFixtureModeActive()) {
    const fixture = await getAnalysisAccess();
    return fixture ? { role: fixture.role, owner: 'e2e' } : null;
  }
  const mobile = await requireMobileFeature('sales');
  if (!mobile.ok) return null;
  const verified = await inventoryVerifiedReadSession();
  return verified && verified.owner === mobile.owner && verified.role === mobile.role ? verified : null;
}
const store = () => createMonthlyGoalsStore(inventoryDdb, inventoryTable('InventoryAnalysisMetadata'));
export async function GET(request: Request) {
  const session = await access();
  if (!session) return NextResponse.json({ error: '認証を確認してください。' }, { status: 403, headers });
  const month = new URL(request.url).searchParams.get('month');
  if (!validGoalMonth(month)) return NextResponse.json({ error: '対象月を確認してください。' }, { status: 422, headers });
  try {
    const saved = isE2EFixtureModeActive() ? { month, revision: 0, goals: null } : await store().read(month);
    return NextResponse.json({ ...saved, owner: session.owner, canManage: session.role === 'ADMIN' }, { headers });
  } catch { return NextResponse.json({ error: '目標を読み込めませんでした。再読込してください。' }, { status: 503, headers }); }
}
export async function PUT(request: Request) {
  const session = await access();
  if (!session || session.role !== 'ADMIN') return NextResponse.json({ error: '管理者のみ目標を保存できます。' }, { status: 403, headers });
  try { requireCatalogMutationOrigin(request); } catch { return NextResponse.json({ error: '送信元を確認できません。' }, { status: 403, headers }); }
  if (isE2EFixtureModeActive()) return NextResponse.json({ error: 'テスト表示では保存できません。' }, { status: 403, headers });
  let body;
  try { body = await catalogJsonBody(request, 2048); } catch { return NextResponse.json({ error: '入力内容を確認してください。' }, { status: 422, headers }); }
  if (!body || typeof body !== 'object' || Object.keys(body).sort().join() !== 'expectedRevision,goals,month') return NextResponse.json({ error: '入力内容を確認してください。' }, { status: 422, headers });
  const input = body as { month: string; expectedRevision: number; goals: MonthlyGoals };
  try {
    const result = await store().save(input.month, input.expectedRevision, input.goals, session.owner);
    if (result.status !== 'ok') return NextResponse.json({ error: result.status === 'conflict' ? '別の端末で更新されました。再読込して確認してください。' : '3項目の入力内容を確認してください。' }, { status: result.status === 'conflict' ? 409 : 422, headers });
    return NextResponse.json({ ...result, owner: session.owner }, { headers });
  } catch { return NextResponse.json({ error: '保存結果を確認できません。再読込してから確認してください。' }, { status: 503, headers }); }
}
