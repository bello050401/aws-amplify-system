import 'server-only';
import {GetCommand, QueryCommand, ScanCommand, type ScanCommandInput} from '@aws-sdk/lib-dynamodb';
import {inventoryDdb, inventoryTable} from '../categoryPersistence';
import {parseCustomFields} from '../customFieldsCodecCore';
import brandCatalog from '../../brands/search.generated.json';
import {buildTurnoverDataset,compileBrands,type CompanyDataset,type FinancialInput} from './companyDataCore.mjs';

const inventoryFields = ['id','name','categoryId','categoryIds','quantity','purchasePrice','salePrice',
  'plannedSalePrice','saleEndDate','transactionDate','market','saleCommission','deletedAt','isDeleted',
  'listingPartition','mergedIntoId','mergedIntoInventoryId','soldAt','outboundBatchId','outboundArrivalBatchId',
  'customFields','brand','maintenanceCost','sellerShippingCost'];
const brands = compileBrands(brandCatalog);
const CACHE_MS = 10 * 60_000;
let cached: {until:number; result:CompanyDataset}|undefined;
let inFlight:Promise<CompanyDataset>|undefined;

function projection(fields:string[]) {
  const names=Object.fromEntries(fields.map((field,i)=>['#f'+i,field]));
  return {ProjectionExpression:Object.keys(names).join(','),ExpressionAttributeNames:names};
}

/** Paginate to exhaustion on each table; never use a partial scan as a snapshot. */
async function records(model:'Inventory'|'Category'|'InventoryAnalysisMetadata', fields:string[]) {
  const base={TableName:inventoryTable(model), ...projection(fields)};
  type Row = Record<string,unknown>;
  const rows:Row[]=[];
  let after:ScanCommandInput['ExclusiveStartKey'];
  do {
    const page: {Items?:Row[];LastEvaluatedKey?:ScanCommandInput['ExclusiveStartKey']} = model==='InventoryAnalysisMetadata'
      ? await inventoryDdb.send(new QueryCommand({...base,ExclusiveStartKey:after,
        KeyConditionExpression:'#scope = :active', ExpressionAttributeValues:{':active':'current'},
        ExpressionAttributeNames:{...base.ExpressionAttributeNames,'#scope':'scope'}}))
      : await inventoryDdb.send(new ScanCommand({...base,ExclusiveStartKey:after}));
    for (const row of page.Items||[]) rows.push(row);
    after=page.LastEvaluatedKey;
  } while (after && Object.keys(after).length);
  return rows;
}

// Optional admin-only evidence, outside the live classification 'current' partition.
// No purchase, inventory, order, accounting or aggregate record is written here.
async function financialInput():Promise<FinancialInput|null> {
  let text=process.env.BELLO_TURNOVER_PL_JSON;
  if (!text) {
    const response=await inventoryDdb.send(new GetCommand({
      TableName:inventoryTable('InventoryAnalysisMetadata'), Key:{scope:'turnover',id:'financial-inputs-v1'},
      ProjectionExpression:'valueJson'
    }));
    if (response.Item) {
      if (typeof response.Item.valueJson!=='string') throw Error('TURNOVER_FINANCE_INVALID');
      text=response.Item.valueJson;
    }
  }
  // The dataset builder validates all four accounts, their balance, and source dates.
  return text ? JSON.parse(text) as FinancialInput : null;
}

async function readDataset():Promise<CompanyDataset> {
  const [Inventory,Category,meta,finance]=await Promise.all([
    records('Inventory',inventoryFields),records('Category',['id','name']),
    records('InventoryAnalysisMetadata',['valueJson']),financialInput()
  ]);
  if (!Category.length && Inventory.length) throw Error('TURNOVER_WORKFLOW_MISSING');
  const Metadata=meta.map(m=>{
    const row=parseCustomFields(m.valueJson);
    if (!row) throw Error('TURNOVER_METADATA_INVALID');
    return row;
  });
  return buildTurnoverDataset({Inventory,Category,Metadata,extractedAt:new Date().toISOString()},brands,finance);
}

/** For the authenticated BELLO sales route; never expose its response through a shared HTTP cache. */
export async function loadTurnoverData():Promise<CompanyDataset> {
  if (cached && cached.until>Date.now()) return cached.result;
  if (!inFlight) {
    inFlight=readDataset().then(result=>{
      cached={result,until:Date.now()+CACHE_MS};
      return result;
    }).finally(()=>{inFlight=undefined;});
  }
  return inFlight;
}
