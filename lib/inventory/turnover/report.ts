import {createHash} from 'node:crypto';
import {calculateTurnover,turnoverSettings} from '../../../components/sales/turnover/turnover-calculation.js';
import type {CompanyDataset} from './companyDataCore.mjs';
import type {TurnoverReport,TurnoverNumbers,TurnoverPolicy,TurnoverStock,TurnoverMetrics,TurnoverVerification} from './reportTypes';

export interface SavedTurnoverSettings {revision:number;overrides:Record<string,unknown>}
// This module is server-only by its callers. Its public wire DTO has no code imports.
// Legacy JavaScript results are narrowed into a field-selected DTO below.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row=Record<string,any>;
const numeric=(v:unknown):number|null=>typeof v==='number'&&Number.isFinite(v)?v:null;
const numbers=(row:Row|undefined):TurnoverNumbers=>Object.fromEntries(Object.entries(row||{})
  .filter(([,v])=>v===null||typeof v==='number').map(([k,v])=>[k,numeric(v)]));
const funding=(v:unknown)=>v==='funded'||v==='shortfall'?v:'unverified';
const text=(v:unknown)=>typeof v==='string'?v:null;
const notes=(v:unknown):string[]=>Array.isArray(v)?v.filter((s):s is string=>typeof s==='string'):[];
const metricKeys=['revenue','retailRevenue','wholesaleRevenue','purchases','cogs','costRate','grossProfit','storage',
  'allocatedStorage','sellingCosts','maintenance','otherSga','contribution','operatingProfit','economicProfit',
  'economicContribution','averageInventory','turnoverMonths','wholesaleQty','wholesaleCogs','wholesaleProfit',
  'cashRecovered','knownCashRecovered','wholesaleCash','endingCash','cashShortfall','endingInventory',
  'endingReceivables','endingTerminalNet','endingKnownTerminalNet','inventoryLoss','boughtQty','retailQty'];
function policy(row:Row|undefined,key:string):TurnoverPolicy|null {
  if(!row?.metrics)return null;
  return {key,threshold:row.threshold??null,thresholds:numbers(row.thresholds),
    metrics:{...Object.fromEntries(metricKeys.map(k=>[k,numeric(row.metrics[k])])),funding:funding(row.metrics.funding)} as TurnoverMetrics,
    monthly:(row.monthly||[]).map(numbers)};
}
function stock(row:Row):TurnoverStock {
  const keys=['cost','currentPrice','expectedSalePrice','ageMonths','saleAgeMonths','recommendedMonths','cumulativeStorage',
    'probability','holdExpected','replacementExpected','delta'];
  return {id:String(row.id),name:String(row.name||''),brand:text(row.brand),category:String(row.category||'未分類'),
    quantity:numeric(row.quantity),...Object.fromEntries(keys.map(k=>[k,numeric(row[k])])),
    candidate:row.candidate===true,overdue:row.overdue===true,
    probabilitySupport:row.probabilitySupport?{atRisk:numeric(row.probabilitySupport.atRisk)??0,
      basis:String(row.probabilitySupport.basis),individualCalibrated:false}:null,
    comparisons:(row.comparisons||[]).map((c:Row)=>({...numbers(c),months:c.months,funding:funding(c.funding),
      feasible:c.feasible===true,conditional:c.conditional===true,recoveryBasis:String(c.recoveryBasis||''),assumptions:notes(c.assumptions)}))} as TurnoverStock;
}
function verification(value:Row):TurnoverVerification {
  const b=value.policyBacktest||{};
  const period=(p:Row|undefined)=>p?{baseline:numbers(p.baseline),selected:numbers(p.selected)}:null;
  return {...numbers(value),cutoff:value.cutoff,end:value.end,reason:text(value.reason),monetary:value.monetary,
    policyBacktest:{status:b.status==='ok'?'ok':'unavailable',reason:text(b.reason),threshold:numeric(b.threshold),
      trainStart:text(b.trainStart),cutoff:text(b.cutoff),end:text(b.end),train:period(b.train),test:period(b.test),notes:notes(b.notes)}} as TurnoverVerification;
}
function canonical(value:unknown):string {
  if(value===null||typeof value!=='object')return JSON.stringify(value)??'null';
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  const row=value as Record<string,unknown>;
  return '{'+Object.keys(row).sort().map(k=>JSON.stringify(k)+':'+canonical(row[k])).join(',')+'}';
}
/** Independent cold loads of unchanged normalized source/settings receive the same token. */
export function turnoverSnapshotToken(data:CompanyDataset,saved:SavedTurnoverSettings):string {
  const hash=createHash('sha256').update(canonical({schemaVersion:data.schemaVersion,asOf:data.asOf,records:data.records,
    settingsEvidence:data.settingsEvidence,markdownEvidence:data.markdownEvidence})).digest('hex');
  return createHash('sha256').update(hash).update(canonical(saved)).digest('hex');
}

export function buildTurnoverReport(data:CompanyDataset,saved:SavedTurnoverSettings,owner:string,
  token:string,checkpoint:()=>void=()=>{}):TurnoverReport {
  const settings=turnoverSettings(data.settingsEvidence,saved.overrides);
  const {history:h,simulation:s,verification:v}=calculateTurnover({records:data.records,settings,asOf:data.asOf,
    markdownEvidence:data.markdownEvidence,financialEvidence:data.settingsEvidence,manualKeys:Object.keys(saved.overrides)},{checkpoint});
  const candidates=(s.candidates||[]).map(stock);
  return {schemaVersion:1,owner,generatedAt:new Date().toISOString(),asOf:data.asOf,
    snapshot:{token,extractedAt:data.extractedAt,settingsRevision:saved.revision,sourceRows:data.coverage.sourceRows,
      retainedRows:data.coverage.retainedRows,analyzedRows:h.coverage.analyzedRows,analyzedUnits:h.coverage.analyzedUnits,
      stockUnits:h.coverage.stockUnits,soldUnits:h.coverage.soldUnits},settings:numbers(settings),
    simulation:{status:s.status,notes:[...notes(s.notes),...data.notes,...data.settingsEvidence.notes],missingCosts:notes(s.missingCosts),
      optimizationBasis:text(s.optimizationBasis),excluded:numeric(s.excluded)??0,
      baseline:policy(s.baseline,'baseline'),scenarios:(s.scenarios||[]).map((r:Row)=>policy(r,String(r.threshold))!),
      optimized:policy(s.optimized,'category'),bestUniformMonths:numeric(s.bestUniform?.threshold),
      candidates,stockTotal:candidates.length,stockOffset:0,stockLimit:candidates.length},
    history:{groups:h.groups.map((g:Row)=>({...numbers(g),category:g.category,
      recommendedMonths:numeric(s.optimized?.thresholds?.[g.category]),coverage:numbers(g.coverage),
      channels:Object.fromEntries(Object.entries(g.channels).map(([k,c])=>[k,numbers(c as Row)])),
      months:g.months.map(numbers),saleDuration:g.saleDuration})),monthlySaleDurations:h.monthlySaleDurations,
      monthlySaleDurationExclusions:h.monthlySaleDurationExclusions,coverage:numbers(h.coverage),
      excluded:numbers(h.excluded),missing:numbers(h.missing)},verification:verification(v)};
}

export function turnoverReportPage(report:TurnoverReport,offset:number,limit:number):TurnoverReport {
  return {...report,simulation:{...report.simulation,candidates:report.simulation.candidates.slice(offset,offset+limit),
    stockOffset:offset,stockLimit:limit}};
}
