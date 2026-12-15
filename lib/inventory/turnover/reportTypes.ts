/** Wire-only DTOs. Safe to import with `import type` from the native application. */
export type TurnoverFunding = 'funded' | 'shortfall' | 'unverified';
export type TurnoverChannel = 'retail' | 'wholesale' | 'unknown';
export type TurnoverNumbers = Record<string, number | null>;
export interface TurnoverMetrics {
  [key: string]: number | null | TurnoverFunding;
  funding: TurnoverFunding;
  revenue: number | null; operatingProfit: number | null; economicProfit: number | null;
  economicContribution: number | null; contribution: number | null;
  costRate: number | null; turnoverMonths: number | null; endingCash: number | null;
  cashShortfall: number | null; endingInventory: number | null;
}
export interface TurnoverPolicy {
  key: string; threshold: number | 'category' | null;
  thresholds: Record<string, number | null>; metrics: TurnoverMetrics;
  monthly: TurnoverNumbers[];
}
export interface TurnoverDuration {
  units: number; datedUnits: number; recordCount: number; datedRecordCount: number;
  missingStartUnits: number; invalidDateUnits: number; meanDays: number | null; medianDays: number | null;
  missingQuantityRecords?:number;
}
export interface TurnoverDurationGroup extends TurnoverDuration {
  channels: Record<string, TurnoverDuration>;
}
export interface TurnoverMonthlyDuration extends TurnoverDurationGroup {
  month: string; categories: Record<string, TurnoverDurationGroup>;
}
/** Acquisition-month actuals in registered yen; unknown cost/quantity keeps totalCost null. */
export interface TurnoverPurchaseSummary {
  recordCount:number; units:number; costKnownUnits:number; missingCostUnits:number; missingQuantityRecords:number;
  knownCost:number|null; totalCost:number|null;
}
export interface TurnoverMonthlyPurchases extends TurnoverPurchaseSummary {
  month:string; categories:Record<string,TurnoverPurchaseSummary>;
}
export interface TurnoverPurchaseExclusion {recordCount:number; units:number|null}
export interface TurnoverCategory {
  category: string; recommendedMonths: number | null;
  recordCount: number; stockUnits: number; retailSoldUnits: number; wholesaleSoldUnits: number; unknownSoldUnits: number;
  meanCost: number | null; meanSalePrice: number | null; meanGrossProfit: number | null; totalNetProfit: number | null;
  coverage: TurnoverNumbers; channels: Record<TurnoverChannel, TurnoverNumbers>;
  months: TurnoverNumbers[]; saleDuration: TurnoverDuration;
}
export interface TurnoverComparison {
  months: number; holdExpected: number | null; replacementExpected: number | null; delta: number | null;
  holdTerminalNet: number | null; replacementTerminalNet: number | null;
  incrementalPurchasedQty: number | null; holdCashShortfall: number | null; replacementCashShortfall: number | null;
  funding: TurnoverFunding; feasible: boolean; conditional: boolean;
  recoveryBasis: string; assumptions: string[];
}
export interface TurnoverStock {
  id: string; name: string; brand: string | null; category: string; quantity: number | null;
  cost: number | null; currentPrice: number | null; expectedSalePrice: number | null;
  ageMonths: number | null; saleAgeMonths: number | null; recommendedMonths: number | null;
  cumulativeStorage: number | null; probability: number | null;
  holdExpected: number | null; replacementExpected: number | null; delta: number | null;
  candidate: boolean; overdue: boolean; comparisons: TurnoverComparison[];
  probabilitySupport: {atRisk: number; basis: string; individualCalibrated: false} | null;
  purchaseDate?:string|null; saleStartDate?:string|null;
}
export interface TurnoverBacktestPeriod {
  baseline: TurnoverNumbers; selected: TurnoverNumbers;
}
export interface TurnoverVerification {
  cutoff: string|null; end: string; holdoutMonths: number; testUnits: number; actualsOnly?:boolean;
  trainingUnits: number; eligibleUnits: number; skippedUnits: number; unknownOutcomeUnits: number;
  predictedRetailUnits: number | null; actualRetailUnits: number | null; brierScore: number | null;
  reason: string | null;
  monetary: Record<string, {units: number; predicted: number | null; actual: number | null; error: number | null}>;
  policyBacktest: {
    status: 'ok' | 'unavailable'; reason: string | null; threshold: number | null;
    trainStart: string | null; cutoff: string | null; end: string | null;
    train: TurnoverBacktestPeriod | null; test: TurnoverBacktestPeriod | null; notes: string[];
    fixedOverheadNote?: string; overheadNote?: string;
  };
}
export interface TurnoverReport {
  schemaVersion: 1; owner: string; generatedAt: string; asOf: string;
  snapshot: {token: string; extractedAt: string; settingsRevision: number; sourceRows: number; retainedRows: number;
    analyzedRows: number; analyzedUnits: number; stockUnits: number; soldUnits: number};
  settings: TurnoverNumbers;
  simulation: {
    status: 'ok' | 'provisional' | 'unavailable'; notes: string[]; missingCosts: string[];
    optimizationBasis: string | null; excluded: number;
    baseline: TurnoverPolicy | null; scenarios: TurnoverPolicy[]; optimized: TurnoverPolicy | null;
    bestUniformMonths: number | null; candidates: TurnoverStock[];
    stockTotal: number; stockOffset: number; stockLimit: number;
    actualsOnly?:boolean;
  };
  history: {
    groups: TurnoverCategory[]; monthlySaleDurations: TurnoverMonthlyDuration[];
    monthlyPurchases:TurnoverMonthlyPurchases[];
    categorySaleDurations:Record<string,TurnoverDurationGroup>;
    monthlyPurchaseExclusions:Record<string,TurnoverPurchaseExclusion>;
    monthlySaleDurationExclusions: {missingEndUnits: number; missingEndRecords: number};
    coverage: TurnoverNumbers; excluded: TurnoverNumbers; missing: TurnoverNumbers;
  };
  verification: TurnoverVerification;
}
