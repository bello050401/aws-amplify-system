import type { ValueSource, InventoryValue } from '../inventoryValue';

export const ANALYSIS_VERSION = 1;
export const UNKNOWN = '__unknown__';
export type Confirmation = 'confirmed' | 'candidate' | 'unknown';
export type Band = '1' | '2-3' | '4-8' | '9+' | 'unknown';
export type Target = 'inventory' | 'sales' | 'acquisitions' | 'retailReference';
export type InventoryHistoryBasis = 'current-v3';
export type Metric = 'amount' | 'quantity' | 'kinds' | 'lots' | 'skus';
export type SkuDimension = 'skuCategory' | 'skuHoldingCount';
export type Dimension = 'category' | 'holding' | 'holdingBand' | 'holdingCount' | 'lot' | 'lotBand' | SkuDimension;
export interface ProductCategory { id:string; label:string; mergedInto?:string }
export interface Taxonomy { type:'taxonomy'; categories:ProductCategory[] }
export interface ProductKind {
  type:'kind'; id:string; state:Confirmation; modelId:string|null; categoryId:string|null;
  specification:{brand:string; model:string; color:string; material:string; size:string; saleUnit:string};
}
export interface Evidence { source:string; recordId:string }
export interface InventoryMetadata {
  type:'inventory'; inventoryId:string;
  categoryId:string|null; categoryState:Confirmation;
  kindId:string|null; kindState:Confirmation;
  lotId:string|null; lotState:Confirmation;
  salesQuantity:number|null; salesQuantityEvidence:Evidence|null;
  retail:'confirmed'|'excluded'|'unknown';
  saleCostTotal:number|null; saleCostEvidence:Evidence|null;
}
/** ID = sourceKey(source, original source line ID), never an unscoped importer ID. */
export interface AcquisitionLot {
  type:'lot'; id:string; source:string; sourceRecordId:string; state:Confirmation;
  date:string; quantity:number|null; costTotal:number|null;
  categoryId:string|null; kindId:string|null;
  merchandise:boolean;
  operation:'acquisition'|'return'|'cancellation'; originalLotId:string|null;
}
export type Metadata = Taxonomy | ProductKind | InventoryMetadata | AcquisitionLot;
export interface MetadataRow { id:string; revision:number; value:Metadata }
export interface AnalysisSource extends ValueSource {
  shippingCost?:number|null;
  dailyPurchaseTotal?:number|null; counterpartyName?:string|null; usedGoodsItemType?:string|null;
  adminMemo?:string|null; note?:string|null; barcode?:string|null;
  name?:string|null; sku?:string|null; saleStartDate?:string|null; transactionDate?:string|null; transactionType?:string|null; purchaseQuantity?:number|null;
  salePrice?:number|null; saleCommission?:number|null; sourceSystem?:string|null; sourceInventoryId?:string|null;
  customFields?:unknown; images?:unknown; market?:string|null;
}
export interface UnknownCounts {
  amount:number; cost:number; quantity:number; category:number; kind:number; lot:number;
  channel:number; origin:number; date:number;
}
export interface Totals {
  amount:number; gross:number; returns:number;
  quantity:number; grossQuantity:number; returnedQuantity:number; kinds:number; lots:number;
  records:number; unknown:UnknownCounts;
  skus?:number;
}
export interface Bucket extends Totals { key:string; label:string; color:string }
export interface Summary extends Totals {
  dimensions:Partial<Record<Dimension,Bucket[]>>;
  unknownSkuRecords?:number;
}
/** Minimal immutable generation projection; images contain a storage reference only. */
export interface Fact {
  id:string; inventoryId:string|null; title:string; imageRef:string|null;
  sku?:string|null;
  date:string|null; category:string; kindId:string|null;
  categoryBasis?:'confirmed'|'title'|'unknown';
  holding:'single'|'multiple'|'unknown'; holdingBand:Band;
  /** Current quantity for the stated basis. Older generations omit these fields. */
  holdingCount?:number|null;
  holdingBasis?:'confirmed-kind'|'inventory-record'|'unknown';
  lot:'single'|'multiple'|'unknown'; lotBand:Band; lotId:string|null;
  amount:number|null; quantity:number|null; kindCount:number; lotCount:number;
  wholesale?: {market:string; sales:number|null; cost:number|null};
  unknown:UnknownCounts;
}
export interface AnalysisMetadata {
  version:1; generation:string; asOf:string; timezone:'Asia/Tokyo'; scopeId:string;
  amountBasis:string; metadataVersions:Record<string,number>; metadataEpoch?:number;
  coverageStart:string; coverageEnd:string; accuracy:'captured-current-source'|'reference-reconstructed';
  inventoryHistory?: {
    basis:'archived-source'; sourceSystem:'ZAICO'; sourceCapturedAt:string; reconstructedAt:string;
    sourceKeyDigest:string; sourceRecordCount:number; unmatchedSourceRecords:number;
    skuBasis:'historical-baseline-and-immutable-link'; historicalIdentityRecords:number; currentIdentityRecords:number;
    unknownQuantityRecords:number; limitations:string[];
  };
  sourceRecordCount:number; unlocatedAcquisitionRecords:number; unlocatedSalesRecords?:number;
  inventorySkuVersion?:1;
  wholesaleVersion?:1|2;
  acquisitionDailyVersion?:1|2;
  /** Read-time inventory availability; never changes the stored captured generation. */
  inventoryHistoryAvailableDays?:string[];
  inventoryHistoryComparableDays?:string[];
  inventoryHistoryV3ArchiveDays?:string[];
  inventoryHistoryOriginalDays?:string[];
  inventoryHistoryOriginalComparableDays?:string[];
}
export interface AnalysisBuild {
  estimatedStockHistory?:import('../estimatedStockHistory').StockHistory;
  purchaseAudit?:PurchaseAuditEntry[];
  metadata:AnalysisMetadata; inventoryValue:InventoryValue;
  categories:ProductCategory[];
  inventory:Fact[]; sales:Fact[]; acquisitions:Fact[]; retailReference:Fact[];
  referenceExclusions:{unknownChannel:number; unknownCost:number; unverifiedOrigin:number; excluded:number; salesAmount:number};
}
export interface Period { start:string; end:string; cutoff:string; timezone:'Asia/Tokyo'; partial:boolean }
export interface AnalysisRequest { target:Target; start?:string; end?:string; generation?:string; daily?:string; rollingDays?:30; historyBasis?:InventoryHistoryBasis }
export interface AnalysisResponse {
  status:'ok'; metadata:AnalysisMetadata; target:Target; period:Period|null;
  summary:Summary; inventoryValue:InventoryValue; referenceExclusions:AnalysisBuild['referenceExclusions'];
  cumulativeSales?:MonthlyCumulativeSales;
  wholesale?:WholesaleSummary;
  acquisitionDaily?:AcquisitionDailySummary;
}
export interface MonthlyCumulativeSales { months:{label:string; values:(number|null)[]}[]; day:number; current:number|null; prior:number|null; difference:number|null; rate:number|null; average:number|null }
export interface WholesalePoint {date:string; sales:number|null; cost:number|null}
export interface WholesaleSummary {
  records:number; sales:number|null; cost:number|null; profit:number|null; costRate:number|null;
  unknownSales:number; unknownCost:number; points:WholesalePoint[];
  markets:{label:string; records:number; sales:number|null; cost:number|null; profit:number|null; costRate:number|null}[];
}
export type AnalysisResult = AnalysisResponse | {status:'missing'|'error'|'expired'};
export interface DrilldownRequest extends AnalysisRequest {
  generation:string; dimension?:Dimension; key?:string; groupKindId?:string;
  groupSku?:string; cursor?:string; limit?:number;
}
export type DetailRecord = Fact & { categoryLabel: string };
export type DetailItem =
  | { type: 'record'; record: DetailRecord }
  | { type: 'group'; group: { kindId: string; representative: DetailRecord; count: number; amount: number | null; quantity: number | null } }
  | { type: 'sku-group'; group: { sku: string; groupKey: string; representative: DetailRecord; count: number; amount: number | null; quantity: number | null } };
export type DetailResult =
  | { status: 'ok'; items: DetailItem[]; nextCursor?: string | null }
  | { status: 'missing' | 'error' | 'expired' };




interface ProvisionalAmounts { provisionalAmount?:number; provisionalCount?:number; combinedAmount?:number }
export interface AcquisitionDailyPoint extends ProvisionalAmounts { date:string; amount:number; gross:number; returns:number; quantity:number; lots:number; records:number; unknownAmount:number; unknownQuantity:number; unknownLots?:number }
export interface AcquisitionDailySummary { points:AcquisitionDailyPoint[]; unlocatedRecords:number; audit?:PurchaseAuditEntry[]; total?:ProvisionalAmounts & {amount:number;quantity:number;unknownAmount:number;unknownQuantity:number;records:number}; }

/** Supplier-day evidence is not a product lot or a category allocation. */
export interface PurchaseAuditEntry {
  provisionalAmount?:number; provisionalBasis?:string;
  date:string; supplier:string; inventoryIds:string[]; lotIds:string[];
  status:'confirmed'|'unresolved'|'excluded'; basis:string; issues:string[];
  amount:number|null; quantity:number|null;
  merchandiseAmount:number|null; merchandiseQuantity:number|null;
  otherAmount:number|null; otherQuantity:number|null; lots:number|null;
}
