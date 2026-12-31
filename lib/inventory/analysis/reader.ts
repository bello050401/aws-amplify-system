import {INVENTORY_VALUE_VERSION} from '../inventoryValue';
import { BatchGetCommand, GetCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { dateOnly, jstDay, shiftDay } from './period';
import { ANALYSIS_RETAIN_DAILY, ANALYSIS_RETAIN_GENERATIONS, ANALYSIS_TARGETS, dailyKey, generationKey, historyDailyKey, historyShardKey, isAnalysisGeneration, parseAnalysisManifest, parseAnalysisShard, shardKey, decodePurchaseAudit, auditKey, hashPayload, ANALYSIS_SHARD_BYTES } from './publicationFormat';
import { drilldownAnalysis, queryAnalysis } from './query';
import { isSkuDimension, isSkuGroupKey } from './skus';
import type { AnalysisBuild, AnalysisRequest, AnalysisResult, DetailResult, Dimension, DrilldownRequest } from './types';

type Db = Pick<DynamoDBDocumentClient, 'send'>;
type ReadResult = { status: 'ok'; build: AnalysisBuild } | { status: 'missing' | 'error' | 'expired' };
const dimensions = new Set<Dimension>(['category', 'holding', 'holdingBand', 'holdingCount', 'lot', 'lotBand', 'skuCategory', 'skuHoldingCount']);
const summaryKeys = ['target', 'start', 'end', 'daily', 'generation', 'rollingDays', 'historyBasis'];
const detailKeys = [...summaryKeys, 'dimension', 'key', 'groupKindId', 'groupSku', 'cursor', 'limit'];

export async function inventoryHistoryAvailability(db:Db,table:string,now=Date.now(),version?:number):Promise<{days:string[];comparableDays:string[];v3ArchiveDays:string[];originalDays:string[];originalComparableDays:string[]}> {
  const today=jstDay(new Date(now).toISOString()),days=new Set<string>(),comparableDays=new Set<string>();
  const v3ArchiveDays=new Set<string>(),originalDays=new Set<string>(),originalComparableDays=new Set<string>();
  // Each namespace has ninety keys, below BatchGet's one-hundred-key ceiling.
  await Promise.all([false,true].map(async archive=>{
    let pending=Array.from({length:ANALYSIS_RETAIN_DAILY/86400},(_,offset)=>({id:(archive?historyDailyKey:dailyKey)(shiftDay(today,-offset))}));
    for(let attempt=0;pending.length&&attempt<5;attempt++){
      if(attempt)await new Promise(resolve=>setTimeout(resolve,25*2**(attempt-1)));
      const expected=new Set(pending.map(key=>key.id)),returned=new Set<string>();
      const result=await db.send(new BatchGetCommand({RequestItems:{[table]:{Keys:pending,ConsistentRead:true,
        ProjectionExpression:'id, generation, analysisRetainUntil'+(version===undefined&&!archive?'':', analysisManifestJson')}}}));
      for(const item of result.Responses?.[table]??[]){
        if(typeof item.id!=='string'||!expected.has(item.id))continue;
        if(returned.has(item.id))throw Error('ANALYSIS_HISTORY_AVAILABILITY_INVALID');
        returned.add(item.id);
        if(!isAnalysisGeneration(item.generation)||Date.parse(item.generation)>now||
          !Number.isSafeInteger(item.analysisRetainUntil)||item.analysisRetainUntil<=Math.floor(now/1000))continue;
        const day=item.id.slice((archive?'analysis:h:v3:d:':'analysis:d:').length);
        if(jstDay(item.generation)!==day)continue;
        if(!archive){days.add(day);originalDays.add(day);}
        let matching=false;
        if(archive||version!==undefined){
          try{
            const header=parseAnalysisManifest(item.analysisManifestJson,item.generation).header;
            if(header.metadata.coverageEnd!==day)continue;
            if(archive&&(header.inventoryValue.version!==3||header.metadata.accuracy!=='reference-reconstructed'))continue;
            matching=header.inventoryValue.version===version;
          }catch{continue;}
        }
        days.add(day);
        if(archive)v3ArchiveDays.add(day);else originalDays.add(day);
        if(matching){comparableDays.add(day);if(!archive)originalComparableDays.add(day);}
      }
      const retry=new Set<string>();
      pending=(result.UnprocessedKeys?.[table]?.Keys??[]).map(key=>{
        if(typeof key.id!=='string'||!expected.has(key.id)||returned.has(key.id)||retry.has(key.id))throw Error('ANALYSIS_HISTORY_AVAILABILITY_INVALID');
        retry.add(key.id);return {id:key.id};
      });
    }
    if(pending.length)throw Error('ANALYSIS_HISTORY_AVAILABILITY_INCOMPLETE');
  }));
  return {days:[...days].sort(),comparableDays:[...comparableDays].sort(),v3ArchiveDays:[...v3ArchiveDays].sort(),originalDays:[...originalDays].sort(),originalComparableDays:[...originalComparableDays].sort()};
}

export async function inventoryHistoryDays(db:Db,table:string,now=Date.now()):Promise<string[]> {
  return (await inventoryHistoryAvailability(db,table,now)).days;
}

export function analysisRequest(value: unknown, detail: true): DrilldownRequest | null;
export function analysisRequest(value: unknown, detail: false): AnalysisRequest | null;
export function analysisRequest(value: unknown, detail: boolean): AnalysisRequest | DrilldownRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const request = value as Record<string, unknown>;
  if (Object.keys(request).some(key => !(detail ? detailKeys : summaryKeys).includes(key))) return null;
  if (!(ANALYSIS_TARGETS as readonly unknown[]).includes(request.target)) return null;
  for (const key of ['start', 'end', 'daily']) {
    const entry = request[key];
    if (entry === undefined) continue;
    if (typeof entry !== 'string' || entry.length !== 10) return null;
    try { dateOnly(entry); } catch { return null; }
  }
  if ((detail || request.generation !== undefined) && !isAnalysisGeneration(request.generation)) return null;
  if (request.rollingDays !== undefined && (request.rollingDays !== 30 || request.target !== 'sales' ||
      request.start !== undefined || request.end !== undefined || request.daily !== undefined)) return null;
  if (request.daily && (request.target !== 'inventory' || request.start || request.end)) return null;
  if (request.historyBasis !== undefined && (request.historyBasis !== 'current-v3' || request.target !== 'inventory' || !request.daily)) return null;
  if (request.target === 'inventory' && (request.start || request.end)) return null;
  if (request.target === 'sales' && (request.start === undefined) !== (request.end === undefined)) return null;
  if (typeof request.start === 'string' && typeof request.end === 'string' &&
      (request.start > request.end || Date.parse(request.end) - Date.parse(request.start) > 3660 * 86400_000)) return null;
  if (detail) {
    if ((request.dimension === undefined) !== (request.key === undefined)) return null;
    if (request.dimension !== undefined && !dimensions.has(request.dimension as Dimension)) return null;
    for (const [key, max] of [['key', 256], ['groupKindId', 256], ['cursor', 3000]] as const) {
      const entry = request[key];
      if (entry !== undefined && (typeof entry !== 'string' || !entry.length || entry.length > max)) return null;
    }
    if (request.limit !== undefined && (typeof request.limit !== 'number' || !Number.isInteger(request.limit) ||
        request.limit < 1 || request.limit > 100)) return null;
    const skuDimension = isSkuDimension(request.dimension as Dimension | undefined);
    if (skuDimension && request.target !== 'inventory') return null;
    if (request.groupSku !== undefined && (!skuDimension || !isSkuGroupKey(request.groupSku))) return null;
    if (request.groupKindId && (skuDimension || (request.target !== 'inventory' && request.target !== 'acquisitions'))) return null;
  }
  return request as unknown as AnalysisRequest | DrilldownRequest;
}

async function readShards(db: Db, table: string, keys: string[]) {
  const found = new Map<string, unknown>();
  // Four bounded chunks in flight. At 16 x 240 KiB, each request stays below the 16 MiB response ceiling.
  for (let offset = 0; offset < keys.length; offset += 64) {
    const group = keys.slice(offset, offset + 64);
    await Promise.all(Array.from({ length: Math.ceil(group.length / 16) }, async (_, batch) => {
      let pending = group.slice(batch * 16, batch * 16 + 16).map(id => ({ id }));
      for (let attempt = 0; pending.length; attempt++) {
        if (attempt === 5) throw new Error('ANALYSIS_SHARD_READ_INCOMPLETE');
        if (attempt) await new Promise(resolve => setTimeout(resolve, 25 * 2 ** (attempt - 1)));
        const result = await db.send(new BatchGetCommand({ RequestItems: {
          [table]: { Keys: pending, ConsistentRead: true, ProjectionExpression: 'id, analysisShardJson' },
        } }));
        const expected = new Set(pending.map(key => key.id));
        for (const item of result.Responses?.[table] ?? []) {
          if (!expected.has(item.id) || found.has(item.id)) throw new Error('ANALYSIS_SHARD_READ_INVALID');
          found.set(item.id, item.analysisShardJson);
        }
        pending = (result.UnprocessedKeys?.[table]?.Keys ?? []).map(item => {
          if (!expected.has(item.id) || found.has(item.id)) throw new Error('ANALYSIS_SHARD_READ_INVALID');
          return { id: item.id };
        });
      }
    }));
  }
  return found;
}

export async function loadAnalysis(db: Db, table: string, request: AnalysisRequest, now = Date.now(), onReadError?: (error: unknown) => Promise<unknown>): Promise<ReadResult> {
  try {
    if(request.historyBasis!==undefined&&(request.historyBasis!=='current-v3'||request.target!=='inventory'||!request.daily))return {status:'error'};
    const archived=request.historyBasis==='current-v3';
    const seconds = Math.floor(now / 1000);
    const getPointer = async (id: string) => (await db.send(new GetCommand({
      TableName: table, Key: { id }, ConsistentRead: true,
      ProjectionExpression: 'generation, analysisManifestJson, analysisRetainUntil',
    }))).Item;
    let pointer;
    if (request.daily) {
      pointer = await getPointer((archived?historyDailyKey:dailyKey)(request.daily));
      if (!pointer || typeof pointer.analysisRetainUntil !== 'number' || pointer.analysisRetainUntil <= seconds) {
        return { status: request.generation ? 'expired' : 'missing' };
      }
      if (request.generation && request.generation !== pointer.generation) {
        if(archived)return {status:'expired'};
        // A subsequent capture on the same JST day must not change the drilldown rows.
        pointer = await getPointer(generationKey(request.generation));
        if (!pointer?.analysisManifestJson || request.generation !== pointer.generation ||
            jstDay(request.generation) !== request.daily ||
            Date.parse(request.generation) / 1000 + ANALYSIS_RETAIN_GENERATIONS <= seconds) return { status: 'expired' };
      }
    } else {
      pointer = await getPointer('current');
      if (request.generation && request.generation !== pointer?.generation) {
        if (Date.parse(request.generation) / 1000 + ANALYSIS_RETAIN_GENERATIONS <= seconds) return { status: 'expired' };
        pointer = await getPointer(generationKey(request.generation));
        if (!pointer?.analysisManifestJson) return { status: 'expired' };
      }
      if (!pointer || pointer.analysisManifestJson === undefined || pointer.analysisManifestJson === null) {
        return { status: request.generation ? 'expired' : 'missing' };
      }
    }
    if (!isAnalysisGeneration(pointer.generation)) return { status: 'error' };
    const manifest = parseAnalysisManifest(pointer.analysisManifestJson, pointer.generation);
    if(archived&&(manifest.header.inventoryValue.version!==3||manifest.header.metadata.accuracy!=='reference-reconstructed'))return {status:'error'};
    // Different inventory bases cannot be compared. Other targets retain their original publications.
    if(request.target==='inventory'&&!request.daily&&manifest.header.inventoryValue.version!==INVENTORY_VALUE_VERSION)return {status:'missing'};
    if(manifest.header.metadata.accuracy==='reference-reconstructed'&&request.target!=='inventory')return {status:'missing'};
    if (request.daily && manifest.header.metadata.coverageEnd !== request.daily) return { status: 'error' };
    const descriptors = manifest.targets[request.target];
    const keys = descriptors.map((_, index) => (archived?historyShardKey:shardKey)(pointer.generation, request.target, index));
    const parts=request.target==='acquisitions'?manifest.header.purchaseAuditParts:undefined;
    const auditKeys=parts?.map((_,i)=>auditKey(pointer.generation,i))??[];
    const found=await readShards(db,table,[...keys,...auditKeys]);
    if(parts)manifest.header.purchaseAuditGzip=auditKeys.map((key,i)=>{
      const value=found.get(key);
      if(typeof value!=='string'||value.length>ANALYSIS_SHARD_BYTES||hashPayload(value)!==parts[i])throw Error('ANALYSIS_AUDIT_INCOMPLETE');
      return value;
    }).join('');
    if(request.target==='acquisitions'&&manifest.header.metadata.acquisitionDailyVersion===2&&!manifest.header.purchaseAuditGzip)throw Error('ANALYSIS_AUDIT_MISSING');
    const build: AnalysisBuild = {
      ...manifest.header, purchaseAudit:request.target==='acquisitions'?decodePurchaseAudit(manifest.header):undefined, inventory: [], sales: [], acquisitions: [], retailReference: [],
      [request.target]: descriptors.flatMap((descriptor, index) => parseAnalysisShard(found.get(keys[index]), descriptor)),
    };
    if(request.target==='inventory'&&!request.daily){
      try{const history=await inventoryHistoryAvailability(db,table,now,build.inventoryValue.version);build.metadata={...build.metadata,inventoryHistoryAvailableDays:history.days,inventoryHistoryComparableDays:history.comparableDays,inventoryHistoryV3ArchiveDays:history.v3ArchiveDays,inventoryHistoryOriginalDays:history.originalDays,inventoryHistoryOriginalComparableDays:history.originalComparableDays};}
      catch{/* Availability is optional; its read failure must preserve the valid captured summary. */}
    }
    return { status: 'ok', build };
  } catch (error) {
    // An observer cannot change the read result or expose SDK payloads to callers.
    try { await onReadError?.(error); } catch { /* best effort */ }
    return { status: 'error' };
  }
}

export function createAnalysisReader(deps: {
  authorize: () => Promise<boolean>;
  load: (request: AnalysisRequest) => Promise<ReadResult>;
  onSummary?: (request: AnalysisRequest, result: AnalysisResult) => Promise<unknown>;
  onComputationError?: (request: AnalysisRequest, error: unknown) => Promise<unknown>;
}) {
  return {
    async summary(input: unknown): Promise<AnalysisResult> {
      if (!await deps.authorize()) return { status: 'error' };
      const request = analysisRequest(input, false);
      if (!request) return { status: 'error' };
      const loaded = await deps.load(request);
      if (loaded.status !== 'ok') return loaded;
      let failure: { error: unknown } | undefined;
      const result = queryAnalysis(loaded.build, request, error => { failure = { error }; });
      try {
        if (failure) await deps.onComputationError?.(request, failure.error);
        if (result.status === 'ok') await deps.onSummary?.(request, result);
      } catch { /* Reporting is best effort and must preserve the summary. */ }
      return result;
    },
    async detail(input: unknown): Promise<DetailResult> {
      if (!await deps.authorize()) return { status: 'error' };
      const request = analysisRequest(input, true);
      if (!request) return { status: 'error' };
      const loaded = await deps.load(request);
      if (loaded.status !== 'ok') return loaded;
      let failure: { error: unknown } | undefined;
      const result = drilldownAnalysis(loaded.build, request, error => { failure = { error }; });
      try { if (failure) await deps.onComputationError?.(request, failure.error); } catch { /* Preserve detail output. */ }
      return result;
    },
  };
}
