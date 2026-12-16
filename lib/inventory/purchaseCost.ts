import {parseCustomFields} from './customFieldsCodecCore';

export interface SoldPurchaseCost {
  version:1;
  basis:'total';
  sourceUnitPrice:number|null;
  soldQuantity:number;
}

/** New sale writes extend a stock unit cost exactly once. Historical sales are
 * never classified from their current quantity or title. */
export function extendPurchaseCost(unitPrice:unknown,quantity:number) {
  const unit=unitPrice==null?null:unitPrice;
  if(unit!==null&&(typeof unit!=='number'||!Number.isSafeInteger(unit)||unit<0))throw Error('仕入単価を0以上の整数で確認してください。');
  const purchasePrice=unit===null?null:unit*quantity;
  if(!Number.isSafeInteger(quantity)||quantity<1||purchasePrice!==null&&!Number.isSafeInteger(purchasePrice))throw Error('売却分の仕入総額が登録可能な範囲を超えています。');
  return {purchasePrice,metadata:{version:1,basis:'total',sourceUnitPrice:unit,soldQuantity:quantity} satisfies SoldPurchaseCost};
}

export function soldPurchaseCost(customFields:unknown):SoldPurchaseCost|null {
  const value=parseCustomFields(customFields)?.__belloPurchaseCost as SoldPurchaseCost|undefined;
  return value?.version===1&&value.basis==='total'&&Number.isSafeInteger(value.soldQuantity)&&value.soldQuantity>0&&
    (value.sourceUnitPrice===null||Number.isSafeInteger(value.sourceUnitPrice)&&value.sourceUnitPrice>=0)?value:null;
}

/** Acquisition reports use the captured pre-sale unit cost. Sale reports always
 * use current purchasePrice, including an operator's later total-cost edit. */
export function acquisitionUnitPrice(row:{purchasePrice?:unknown;customFields?:unknown}):unknown {
  const cost=soldPurchaseCost(row.customFields);
  return cost?cost.sourceUnitPrice:row.purchasePrice;
}

export function purchaseCostLabel(row:{saleEndDate?:unknown;customFields?:unknown}):string {
  return soldPurchaseCost(row.customFields)||row.saleEndDate?'仕入総額（売却数量分）':'仕入単価（1点あたり）';
}

