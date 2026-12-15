/* eslint-disable @typescript-eslint/no-explicit-any -- Typed bridge to existing untyped JS; the wire DTO is separate. */
import type {Product,CompanyDataset} from '../../../lib/inventory/turnover/companyDataCore.mjs';
// The legacy calculation modules are JavaScript. This bridge is server/internal only;
// native code imports the deliberately smaller reportTypes DTO instead.
export function turnoverSettings(evidence: CompanyDataset['settingsEvidence'],overrides?:Record<string,unknown>): Record<string,any>;
export function calculateTurnover(input:{records:Product[];purchaseHistory?:CompanyDataset['purchaseHistory'];settings:Record<string,unknown>;asOf:string;
  markdownEvidence?:CompanyDataset['markdownEvidence'];financialEvidence:CompanyDataset['settingsEvidence'];manualKeys:string[];decisionInputs?:Record<string,Record<string,number|null>>},
  runtime?:{checkpoint?:()=>void;actualsOnly?:boolean}):{history:any;verification:any;simulation:any;stopping:any};
