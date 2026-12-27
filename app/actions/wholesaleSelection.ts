"use server";
import {getVerifiedInventoryAccess} from '@/lib/amplify/requireInventoryUser';
import {importWholesaleSelection} from '@/lib/listing/wholesaleSelectionServer';
export async function importWholesaleSelectionAction(value:unknown){const access=await getVerifiedInventoryAccess();if(access.kind!=='authorized'||access.role!=='ADMIN'||!access.owner)throw Error('ログインしてください。');return importWholesaleSelection(access.role,access.owner,value);}
