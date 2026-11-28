/** Only newly selected wholesale stock changes its selling classification.
 * Unrelated categories (owner/checker/storage labels) remain intact. */
export function wholesaleOnlyCategories(current:readonly string[],wholesaleId:string,normalSaleIds:readonly string[]){
 return [wholesaleId,...current.filter(id=>id!==wholesaleId&&!normalSaleIds.includes(id))];
}
