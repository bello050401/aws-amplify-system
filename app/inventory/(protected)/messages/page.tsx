import { requireInventoryAdminPage } from '@/lib/inventory/adminPage';
import {getInventoryRole} from '@/lib/amplify/requireInventoryUser';
import {Office} from '@/components/office/Office';
export const viewport={width:'device-width',initialScale:1};
export const metadata={title:'AIオフィス | BELLO'};
export default async function MessagesPage(){
  await requireInventoryAdminPage();
const role=await getInventoryRole();if(role!=='ADMIN')return null;return <Office/>;}
