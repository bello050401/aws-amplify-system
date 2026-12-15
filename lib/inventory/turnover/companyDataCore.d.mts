export interface BrandRule { brand: string; length: number; re: RegExp }
import type {TurnoverMonthlyPurchases,TurnoverPurchaseExclusion} from './reportTypes';
export interface PurchaseHistory {
  monthlyPurchases:TurnoverMonthlyPurchases[];monthlyPurchaseExclusions:Record<string,TurnoverPurchaseExclusion>;
}
export interface PurchaseFact {
  id:string;name:string;category:string|null;purchaseDate:string|null;purchaseCost:number|null;quantity:number|null;
  purchaseDateIssue?:'missing'|'invalid'|'future'|'after-sale'|null;purchaseReturned?:boolean;
}
export interface FinancialInput {period:string; observedOn:string; expenses:number; rent:number; fees:number; shipping:number}
export interface Product {
  id:string; name:string; category:string|null; brand:string|null; purchaseDate:string|null; saleStartDate:string|null; saleEndDate:string|null; saleDate:string|null; conditionRating:string|null; saleEndMissing?:boolean;
  status:'sold'|'stock'|'closed'|'unknown'; exitType?:'disposal'|'giveaway'|null; channel:'retail'|'wholesale'|'unknown'; purchaseCost:number|null;
  salePrice:number|null; currentPrice:number|null; initialPrice:number|null; fee:number|null; shipping:number|null;
  maintenance:number|null; quantity:number; quantityBasis?:string; brandBasis?:string; settlementBasis?:string;
  purchaseDateIssue?:'missing'|'invalid'|'future'|'after-sale'; returned?:boolean;
}
export interface Coverage {
  sourceRows:number; retainedRows:number; excluded:Record<string,number>; status:Record<string,number>;
  channel:Record<string,number>; quantityBasis:Record<string,number>; brandBasis:Record<string,number>;
  categoryBasis:Record<string,number>; fields:Record<string,{known:number;total:number}>; purchaseRange:string[]; saleRange:string[];
}
export interface CompanyDataset {
  markdownEvidence?:{status:'ok'|'unavailable';linkedIds:string[];events:{id:string;date:string}[]};
  schemaVersion:number; extractedAt:string; asOf:string; records:Product[]; purchaseHistory?:PurchaseHistory; coverage:Coverage;
  sources:string[]; notes:string[];
  settingsEvidence:{values:Record<string,number>;notes:string[];sources:string[];period?:string;observedOn?:string};
}
export function compileBrands(rows:string[][]):BrandRule[];
export function buildTurnoverDataset(
  source:{Inventory:Record<string,unknown>[];Category:Record<string,unknown>[];Metadata:Record<string,unknown>[];extractedAt:string},
  brands:BrandRule[],finance:FinancialInput|null
):CompanyDataset;
