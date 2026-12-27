import { requireInventoryAdminPage } from '@/lib/inventory/adminPage';
import Link from 'next/link';
import { getInventoryRole } from '@/lib/amplify/requireInventoryUser';
import { InventoryHeader } from '../../InventoryHeader';
import { ExternalShare } from './ExternalShare';

export const metadata = { title: '取引先への商品共有 | BELLO 在庫管理' };

export default async function InventorySharePage() {
  await requireInventoryAdminPage();

  const role = await getInventoryRole();
  if (!role) return null;
  return <><InventoryHeader role={role} center={<h1 className="text-lg font-bold">社外共有</h1>} /><main className="flex-1 overflow-y-auto p-5 md:p-8"><div className="mx-auto max-w-3xl"><Link href="/inventory" className="text-sm underline">← 在庫一覧へ</Link>{role === 'ADMIN' ? <ExternalShare /> : <p className="mt-8" role="alert">社外共有にはADMIN権限が必要です。</p>}</div></main></>;
}
