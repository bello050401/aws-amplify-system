import { requireInventoryAdminPage } from '@/lib/inventory/adminPage';
import {notFound} from 'next/navigation';
import {getInventoryRole} from '@/lib/amplify/requireInventoryUser';
import {readFinance} from '@/lib/finance/store';
import {InventoryHeader} from '../../../InventoryHeader';
import {ManagementShell} from '@/components/inventory/ManagementShell';
import {FinanceDashboard} from './FinanceDashboard';
export const dynamic='force-dynamic';
export default async function FinancePage(){
  await requireInventoryAdminPage();
const role=await getInventoryRole();if(role!=='ADMIN')notFound();let view=null;try{view=await readFinance();}catch{/* Failure is explicitly shown rather than replaced with zero. */}return <div className="flex h-full min-h-0 flex-col"><InventoryHeader role={role} center={<h1 className="font-bold">経営分析</h1>}/><ManagementShell admin active="finance"><FinanceDashboard initial={view}/></ManagementShell></div>;}
