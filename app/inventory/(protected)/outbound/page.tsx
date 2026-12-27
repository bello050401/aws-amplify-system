import { requireInventoryAdminPage } from '@/lib/inventory/adminPage';
import {OutboundScreen} from './OutboundScreen';
export const dynamic='force-dynamic';
export default async function OutboundPage(){
  await requireInventoryAdminPage();
return <OutboundScreen/>;}
