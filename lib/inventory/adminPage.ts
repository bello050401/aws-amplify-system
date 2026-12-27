import { redirect } from 'next/navigation'
import { getInventoryRole } from '@/lib/amplify/requireInventoryUser'

export async function requireInventoryAdminPage(){
 if(await getInventoryRole()!=='ADMIN')redirect('/inventory')
}
