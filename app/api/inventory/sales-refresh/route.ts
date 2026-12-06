import { inventoryVerifiedReadSession } from '@/lib/inventory/mutationSession';
import { createSalesRefreshHttp } from '@/lib/inventory/salesRefreshHttp';
import { startSalesRefresh, readSalesRefresh } from '@/lib/inventory/salesRefresh';

export const dynamic = 'force-dynamic';
const handler = createSalesRefreshHttp({
  session: inventoryVerifiedReadSession,
  start: startSalesRefresh,
  read: readSalesRefresh,
});
export const GET = handler;
export const POST = handler;
