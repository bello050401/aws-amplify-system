import {notFound} from 'next/navigation';
import {getInventoryRole} from '@/lib/amplify/requireInventoryUser';
import {readFinance} from '@/lib/finance/store';
import {InventoryHeader} from '../../../InventoryHeader';
import {ManagementChooser} from '@/components/inventory/ManagementChooser';
import {FinanceDashboard} from './FinanceDashboard';
export const dynamic='force-dynamic';
export default async function FinancePage(){const role=await getInventoryRole();if(role!=='ADMIN')notFound();let view=null;try{view=await readFinance();}catch{/* Failure is explicitly shown rather than replaced with zero. */}return <div className="flex h-full flex-col"><InventoryHeader role={role} center={<h1 className="font-bold">経営分析</h1>}/><main className="overflow-auto p-4 md:p-8"><ManagementChooser admin active="finance"/><FinanceDashboard initial={view}/></main></div>;}
