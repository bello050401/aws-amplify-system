import { requireInventoryAdminPage } from '@/lib/inventory/adminPage';
import { ListingNavigation } from "../ListingNavigation";
import {Suspense} from 'react';
import {getInventoryRole} from '@/lib/amplify/requireInventoryUser';
import {loadMarkdownAction} from '@/app/actions/markdown';
import {InventoryHeader} from '../../../InventoryHeader';
import {MarkdownClient} from '../MarkdownClient';
export const metadata={title:'値下げ | BELLO 在庫管理'};
async function MarkdownData(){const data=await loadMarkdownAction().catch(()=>null);return <MarkdownClient initialData={data}/>;}
export default async function MarkdownPage(){
  await requireInventoryAdminPage();
const role=await getInventoryRole();if(!role)return null;return <div className="flex h-full flex-col"><InventoryHeader role={role} center={<h1 className="text-base font-bold text-gray-900">EC出品 · 値下げ</h1>}/>
      <ListingNavigation current="markdown" />
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-6"><Suspense fallback={<p role="status">値下げ一覧を読み込み中…</p>}><MarkdownData/></Suspense></div></div>;}
