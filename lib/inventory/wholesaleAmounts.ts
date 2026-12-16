import {soldPurchaseCost} from './purchaseCost';
import {parseCustomFields} from './customFieldsCodecCore';

// Match recorded destinations, never a broad workflow label.
const MARKETS = new Set(['リステージ','リステージ業者間','トレファク業者間','バッタヤ','バッタヤライブ','その他の業者']);
export const isWholesaleMarket = (market:unknown) => typeof market==='string' && MARKETS.has(market.trim());
export interface WholesaleAmounts {
  /** Unversioned records are the original v1 contract. */
  version?:1; saleBasis:'unit'|'total'; costBasis:'unit'|'total'; soldQuantity:number;
}

/** Only captured sale quantities authorize multiplication, never titles or current stock. */
export function wholesaleAmounts(customFields:unknown) {
  const custom=parseCustomFields(customFields);
  const cost=soldPurchaseCost(customFields);
  // The new sale writer saves both fields as transaction totals on every route.
  if(cost)return {saleBasis:'total',costBasis:'total',soldQuantity:cost.soldQuantity};
  const explicit=custom?.__belloWholesaleAmounts;
  if(explicit!==undefined){
    const value=explicit && typeof explicit==='object' && !Array.isArray(explicit) ? explicit as Record<string,unknown> : {};
    if(value.version!==undefined && value.version!==1)return {saleBasis:null,costBasis:null,soldQuantity:null};
    return {saleBasis:value.saleBasis,costBasis:value.costBasis,soldQuantity:value.soldQuantity};
  }
  const sale=custom?.__belloSale as Record<string,unknown>|undefined;
  // Supported sale registration saves a transaction total and copies source unit cost.
  if(sale && Number.isSafeInteger(sale.physicalQuantity) && Number(sale.physicalQuantity)>0)
    return {saleBasis:'total',costBasis:'unit',soldQuantity:sale.physicalQuantity};
  // Ambiguous historical imports retain their original total-valued interpretation.
  return {saleBasis:'total',costBasis:'total',soldQuantity:null};
}
