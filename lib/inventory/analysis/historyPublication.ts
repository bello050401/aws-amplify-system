import {TransactWriteCommand, type DynamoDBDocumentClient} from '@aws-sdk/lib-dynamodb';
import {ANALYSIS_RETAIN_DAILY, dailyKey, generationKey, historyDailyKey, historyGenerationKey, HISTORY_DAILY_GROUP, HISTORY_GENERATION_GROUP, makeAnalysisManifest, parseAnalysisManifest} from './publicationFormat';
import type {AnalysisBuild} from './types';

/** A reviewable, bounded atomic create. Never updates current, captured daily
 * observations, existing generations or original source archives. */
export function historicalPublicationItems(build:AnalysisBuild, actor:string, historyBasis?:'current-v3'){
  if((historyBasis&&build.inventoryValue.version!==3)||build.metadata.accuracy!=='reference-reconstructed'||!build.metadata.inventoryHistory||
    build.sales.length||build.acquisitions.length||build.retailReference.length)throw Error('HISTORY_PUBLICATION_BASIS');
  const {dailyManifest,shards}=makeAnalysisManifest(build,historyBasis),{generation,coverageEnd,sourceRecordCount}=build.metadata;
  const json=JSON.stringify(dailyManifest);parseAnalysisManifest(json,generation);
  const until=Math.floor(Date.parse(coverageEnd)/1000)+ANALYSIS_RETAIN_DAILY+86400;
  const base={__typename:'SalesAggregateSnapshot',generation,monthsJson:'[]',sourceRecordCount,
    rebuiltBy:actor,rebuiltAt:build.metadata.inventoryHistory.reconstructedAt,createdAt:build.metadata.inventoryHistory.reconstructedAt,
    updatedAt:build.metadata.inventoryHistory.reconstructedAt};
  const items=[
    {...base,id:(historyBasis?historyDailyKey:dailyKey)(coverageEnd),analysisManifestJson:json,analysisRetentionGroup:historyBasis?HISTORY_DAILY_GROUP:'daily',analysisRetainUntil:until},
    {...base,id:(historyBasis?historyGenerationKey:generationKey)(generation),analysisManifestJson:json,analysisShardIds:shards.map(s=>s.id),analysisRetentionGroup:historyBasis?HISTORY_GENERATION_GROUP:'generation',analysisRetainUntil:until},
    ...shards.map(s=>({...base,id:s.id,analysisShardJson:s.json})),
  ];
  if(items.length>100||items.some(item=>Buffer.byteLength(JSON.stringify(item))>390*1024)||
    items.reduce((n,item)=>n+Buffer.byteLength(JSON.stringify(item)),0)>3_900_000)throw Error('HISTORY_PUBLICATION_SIZE');
  return items;
}

export async function publishHistoricalInventory(db:Pick<DynamoDBDocumentClient,'send'>,table:string,build:AnalysisBuild,actor:string,historyBasis?:'current-v3'){
  const items=historicalPublicationItems(build,actor,historyBasis);
  try{await db.send(new TransactWriteCommand({TransactItems:items.map(Item=>({Put:{TableName:table,Item,ConditionExpression:'attribute_not_exists(id)'}}))}));return true;}
  catch(error){
    const e=error as {name?:string;CancellationReasons?:{Code?:string}[]};
    if(e.name==='TransactionCanceledException'&&e.CancellationReasons?.some(reason=>reason.Code==='ConditionalCheckFailed'))return false;
    throw error;
  }
}
