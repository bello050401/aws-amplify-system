import { requireInventoryAdminPage } from '@/lib/inventory/adminPage';
import {getInventoryRole} from '@/lib/amplify/requireInventoryUser';
import {InventoryHeader} from '../../InventoryHeader';
import {ManagementChooser} from '@/components/inventory/ManagementChooser';
import {ManagementShell} from '@/components/inventory/ManagementShell';
export const dynamic='force-dynamic';
export default async function ManagementPage(){
  await requireInventoryAdminPage();

 const role=await getInventoryRole();if(!role)return null;
 return <div className="flex h-full min-h-0 flex-col"><InventoryHeader role={role} center={<h1 className="font-bold">経営分析</h1>}/><ManagementShell admin={role==='ADMIN'} active="home"><h2 className="mb-2 text-2xl font-bold">何を確認しますか？</h2><p className="mb-6 text-sm text-slate-500">売上・在庫・会計から、見たい数字を選んでください。</p><ManagementChooser admin={role==='ADMIN'}/></ManagementShell></div>;
}
