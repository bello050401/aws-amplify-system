import {createHash} from 'node:crypto';
import type {CompanyDataset} from './companyDataCore.mjs';
import type {SavedTurnoverSettings} from './reportProjection';

function canonical(value:unknown):string {
  if(value===null||typeof value!=='object')return JSON.stringify(value)??'null';
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  const row=value as Record<string,unknown>;
  return '{'+Object.keys(row).sort().map(k=>JSON.stringify(k)+':'+canonical(row[k])).join(',')+'}';
}
/** Independent cold loads of unchanged normalized source/settings receive the same token. */
export function turnoverSnapshotToken(data:CompanyDataset,saved:SavedTurnoverSettings):string {
  const hash=createHash('sha256').update(canonical({schemaVersion:data.schemaVersion,asOf:data.asOf,records:data.records,
    ...(data.purchaseHistory?{purchaseHistory:data.purchaseHistory}:{}),
    settingsEvidence:data.settingsEvidence,markdownEvidence:data.markdownEvidence})).digest('hex');
  return createHash('sha256').update(hash).update(canonical(saved)).digest('hex');
}
