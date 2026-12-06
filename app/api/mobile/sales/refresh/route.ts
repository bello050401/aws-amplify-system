import { requireMobileFeature } from '@/lib/mobile/session';
import { inventoryVerifiedReadSession } from '@/lib/inventory/mutationSession';
import { createSalesRefreshHttp } from '@/lib/inventory/salesRefreshHttp';
import { startSalesRefresh, readSalesRefresh } from '@/lib/inventory/salesRefresh';

export const dynamic = 'force-dynamic';
const handler = createSalesRefreshHttp({
  mobile: true,
  session: async () => {
    const mobile = await requireMobileFeature('sales');
    if (!mobile.ok) return null;
    // Reuse the existing native signed Cognito-cookie bridge, including signature verification.
    const verified = await inventoryVerifiedReadSession();
    return verified && verified.owner === mobile.owner && verified.role === mobile.role ? verified : null;
  },
  start: startSalesRefresh,
  read: readSalesRefresh,
});
export const GET = handler;
export const POST = handler;
