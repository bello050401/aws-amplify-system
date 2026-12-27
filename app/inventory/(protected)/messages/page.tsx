import {getInventoryRole} from '@/lib/amplify/requireInventoryUser';
import {Office} from '@/components/office/Office';
export const viewport={width:'device-width',initialScale:1};
export const metadata={title:'AIオフィス | BELLO'};
export default async function MessagesPage(){const role=await getInventoryRole();if(!role)return null;return <Office/>;}
