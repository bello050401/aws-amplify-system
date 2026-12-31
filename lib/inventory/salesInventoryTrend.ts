import type { InventoryValueView } from './inventoryValue';
import type { SalesTrendPoint } from './salesViewTypes';
import { salesReportInventoryActual } from './salesReportInventoryActuals';

const jstMonth = (date: Date) => new Date(date.getTime() + 9 * 3600_000).toISOString().slice(0, 7);
/** Existing immutable month-end values; only the actual current month may use current. */
export async function inventoryTrendValue(month: string, load: (month?: string) => Promise<InventoryValueView>, now = new Date(), estimate?:{total:number;selling?:number}): Promise<NonNullable<SalesTrendPoint['inventory']>> {
  const currentMonth = jstMonth(now);
  if (month > currentMonth) return { status: 'missing' };
  const current = month === currentMonth;
  try {
    const view = await load(current ? undefined : month);
    if (view.status === 'missing' && !current) {
      const actual = salesReportInventoryActual(month);
      const total=actual?.total??estimate?.total;
      if(month<'2023-01'||total===undefined||!Number.isSafeInteger(total)||total<0)return {status:'missing'};
      const selling=estimate?.selling;
      const [year,m]=month.split('-').map(Number);
      return {...(actual??{status:'ok' as const,total,current:false,estimated:true,source:'仕入・販売履歴から推計',
        asOf:new Date(Date.UTC(year,m,1)-9*3600_000-1).toISOString()}),
        ...(selling!==undefined&&Number.isSafeInteger(selling)&&selling>=0&&selling<=total?{selling,sellingEstimated:true}:{})};
    }
    if (view.status !== 'ok') return { status: view.status };
    const { value } = view;
    const asOf = new Date(value.asOf);
    if (!Number.isFinite(asOf.getTime()) || asOf > now || jstMonth(asOf) !== month || (!current && value.month !== month)) return { status: 'error' };
    const selling=value.groups?.find(g=>g.key==='selling')?.amount;
    return { status: 'ok', total: value.total, selling, asOf: value.asOf, source: value.source, current };
  } catch { return { status: 'error' }; }
}

export function inventoryTrendLabel(point: SalesTrendPoint): string {
  const value = point.inventory;
  if (value?.status === 'error') return '在庫金額 取得エラー';
  if (value?.status !== 'ok' || value.total === undefined || !value.asOf) return '在庫金額 データなし';
  const date = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(value.asOf));
  return `在庫金額 ¥${value.total.toLocaleString('ja-JP')}（${value.current ? '当月途中' : '月末'}・${date} JST${value.source ? `・${value.source}` : ''}）`;
}
