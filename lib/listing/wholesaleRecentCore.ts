import type {WholesaleRecentRow} from './wholesaleRecent';
export function wholesaleResultWrite(table:string,input:{actor:string;mutationId:string;receiptKey:string;inventoryId:string;name:unknown;displayId:unknown;quantity:number;at:string;source:WholesaleRecentRow['source']}){
 const item={pk:'ECONVENI#WHOLESALE_RESULT#'+encodeURIComponent(input.actor)+'#'+input.mutationId+'#'+input.inventoryId,actor:input.actor,receiptKey:input.receiptKey,inventoryId:input.inventoryId,name:String(input.name??input.inventoryId),displayId:String(input.displayId??input.inventoryId),quantity:input.quantity,at:input.at,source:input.source,status:'saved'};
 return {Put:{TableName:table,Item:item,ConditionExpression:'attribute_not_exists(pk)'}};
}
