import { requireInventoryAdminPage } from '@/lib/inventory/adminPage';
import { ListingNavigation } from "../ListingNavigation";
import { Suspense } from "react";
import {importWholesaleSelectionAction} from '@/app/actions/wholesaleSelection';
import { getInventoryRole } from "@/lib/amplify/requireInventoryUser";
import { loadWholesaleAction, saveWholesaleAction } from "@/app/actions/wholesale";
import { InventoryHeader } from "../../../InventoryHeader";
import { WholesaleTable } from "../WholesaleTable";
import {WholesalePendingReceipts} from '../WholesalePendingReceipts';
import {loadWholesaleResumptionsAction} from '@/app/actions/wholesaleResume';

export const metadata = { title: "業販一覧 | BELLO 在庫管理" };
async function WholesaleData() {
  const [data,pending]=await Promise.all([loadWholesaleAction().catch(()=>null),loadWholesaleResumptionsAction().catch(()=>null)]);
  return <><WholesalePendingReceipts initialData={pending} loadData={loadWholesaleResumptionsAction}/><WholesaleTable initialData={data} loadData={loadWholesaleAction} saveData={saveWholesaleAction} importSelection={importWholesaleSelectionAction}/></>;
}
export default async function WholesalePage() {
  await requireInventoryAdminPage();

  const role = await getInventoryRole();
  if (!role) return null;
  return <div className="flex h-full flex-col"><InventoryHeader role={role} center={<h1 className="text-base font-bold text-gray-900">EC出品 · 業販</h1>}/>
      <ListingNavigation current="wholesale" />
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-6"><Suspense fallback={<p role="status">業販一覧を読み込み中…</p>}><WholesaleData/></Suspense></div></div>;
}
