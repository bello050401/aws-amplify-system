/** Only the item detail endpoint. A generic 400 is not proof of absence. */
export async function baseItemMissing(response:Response){
 if(response.status===404)return true;
 if(response.status!==400)return false;
 const body=await response.clone().json().catch(()=>null);
 return body?.error==='no_item' && !body.item;
}
