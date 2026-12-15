import {loadInventoryValue} from '@/lib/inventory/inventoryValueStore';
import {PendingPaymentPanel} from '@/components/inventory/PendingPaymentPanel';

export async function PendingPaymentSnapshot() {
  const view=await loadInventoryValue();
  const value=view.status==='ok'?view.value:undefined;
  return <PendingPaymentPanel summary={value?.pendingPaymentSummary} asOf={value?.asOf} error={view.status==='error'}/>;
}
