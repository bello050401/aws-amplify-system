import { requireInventoryAdminPage } from '@/lib/inventory/adminPage';
export default async function Layout({children}:{children:React.ReactNode}){await requireInventoryAdminPage();return children}
