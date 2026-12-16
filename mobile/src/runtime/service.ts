import { createSystemErrorReporter, safeErrorClass, safeErrorDigest } from '../../../lib/systemErrors/client';
import {readFinanceEnvelope} from '../domain/finance';
import type {FinanceView} from '../../../lib/finance/model';
import type { SystemErrorSignal } from '../../../lib/systemErrors/contract';
import type { InventorySearchInput } from "../domain/search";
import { Amplify } from "aws-amplify";
import { Platform, Linking, Share } from "react-native";
import { CatalogSelectionError, type CatalogSelectionPorts, type CatalogSelectionData } from '../../../lib/inventory/partnerCatalogSelection';
import type { CatalogGrant } from '../../../lib/inventory/partnerCatalog/types';
import { fetchAuthSession, getCurrentUser } from "aws-amplify/auth";
import { cognitoUserPoolsTokenProvider } from "aws-amplify/auth/cognito";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { nativeSessionCookies } from "./sessionCookies";
import { SecureTokenStorage } from "./secureTokenStorage";
import { isInventoryItem } from "../domain/snapshot";
import { isInventoryGallery, type InventoryGallery, type InventoryItem, type InventoryOptions, type InventoryThumbnail, type PendingPhoto, type UploadedPhoto } from "../domain/inventory";
import { isMobileFeatures, type MobileFeatures } from "../domain/access";
import {waitForSalesRefresh} from '../../../lib/inventory/salesRefreshClient';
import {fetchTurnoverReport,turnoverSession} from './turnoverReport';
import {fetchBrowserTurnoverReport} from './turnoverWorker';
import type {SalesResponse} from "../ui/SalesScreen";
import type {MonthlyGoalsPorts} from '../ui/MonthlySalesGoals';
import {validGoals,validGoalMonth} from '../../../lib/inventory/monthlyGoals';
import type {AnalysisPorts,AnalysisResult,AnalysisTransport,DetailResult} from '../../../lib/inventory/analysisUi/model';
import { InventoryWriteError, type SaveRequest } from "../domain/editor";
import { InventoryReadError } from "../domain/readError";
import type { QuantityPlanningCalculationResult, QuantityPlanningConditions, QuantityPlanningReadResult, QuantityPlanningSaveRequest } from "../../../lib/inventory/quantityPlanning/contracts";
import type { QuantityPlanningPorts } from "../../../lib/inventory/quantityPlanning/useQuantityPlanning";
import type { DeleteRequest } from "../domain/inventoryActions";
import { readJson, ReadHttpError } from "./readJson";
import {StockSplitError,type StockSplitRequest,type StockSplitResult} from '../../../lib/inventory/stockSplitInput';
import type {StockSplitSaved} from '../ui/StockSplitScreen';
import {MobileSoldOutError,type SoldOutSaved} from '../domain/soldOut';
import type {SoldOutRequest,SoldOutResult} from '../../../lib/inventory/soldOutInput';
import type {CatalogDelta} from '../domain/catalogProtocol';
import {singleFlight} from '../domain/singleFlight';
import {detailTiming} from './detailTiming';
import {validCategoryChoices,type CategoryChoice} from '../domain/categoryFilter';
import {WholesaleRejectedError,type WholesalePorts,type WholesaleData} from '../domain/wholesale';
import type {WholesaleSaveRequest,WholesaleSaveResult} from '../../../lib/listing/wholesale';
import {wholesaleRecoveryStore,type WholesaleRecovery} from '../../../lib/listing/wholesaleRecovery';
import {MarkdownRejectedError,type MarkdownData,type MarkdownPorts} from '../domain/markdown';
import type {MarkdownJob,MarkdownQueueRequest} from '../../../lib/listing/markdown';

async function markdownRequest(query='',body?:MarkdownQueueRequest|{refreshCatalog:true}):Promise<{value:unknown;cookie?:string}>{
 const session=await authenticatedSession(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60000);
 try{
  const response=await monitoredFetch(API_ORIGIN+'/api/mobile/markdown'+query,{method:body?'POST':'GET',credentials:'same-origin',redirect:'error',signal:controller.signal,headers:{Accept:'application/json',...(session.cookie?{Cookie:session.cookie}:{}),...(body?{'Content-Type':'application/json','X-Bello-Mobile':'1'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  if(response.status===401||response.status===403)throw new StaffSessionError('値下げ機能の利用権限を確認してください。');
  if(!response.ok){if(body&&("refreshCatalog" in body||response.status>=400&&response.status<500)){const error=await response.json().catch(()=>null);throw new MarkdownRejectedError(typeof error?.error==='string'?error.error:'受け付けられませんでした。最新情報と権限を確認してください。');}throw Error('値下げ情報を取得できませんでした。');}
  return {value:await response.json(),cookie:session.cookie};
 }finally{clearTimeout(timer);}
}
export const markdownPorts:MarkdownPorts={
 newMutationId:()=>{throw Error('Mutation ID must be provided by the app');},
 load:async refreshCatalog=>{if(refreshCatalog)await markdownRequest('',{refreshCatalog:true});const {value,cookie}=await markdownRequest(),data=value as MarkdownData;if(!Array.isArray(data?.items)||typeof data.canEdit!=='boolean'||!Array.isArray(data.warnings))throw Error('値下げ一覧の形式を確認できません。');return {...data,authenticatedImageOrigin:API_ORIGIN,items:data.items.map(row=>({...row,imageUrl:row.imageUrl?new URL(row.imageUrl,API_ORIGIN).href:null})),...(cookie?{imageHeaders:{Cookie:cookie}}:{})};},
 queue:async request=>{if(!mobileWritesEnabled())throw new MarkdownRejectedError('このアプリの保存機能は現在利用できません。');const {value}=await markdownRequest('',request);return value as MarkdownJob;},
 jobs:async()=>{const {value}=await markdownRequest('?jobs=1');if(!Array.isArray(value))throw Error('処理履歴を確認できません。');return value as MarkdownJob[];},
 status:async id=>(await markdownRequest('?jobId='+encodeURIComponent(id))).value as MarkdownJob|null,
};

async function wholesaleRequest(body?:WholesaleSaveRequest|WholesaleRecovery,suffix=''):Promise<{value:unknown;cookie?:string}>{
 const session=await authenticatedSession(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60000);
 try{
  const response=await monitoredFetch(API_ORIGIN+'/api/mobile/wholesale'+suffix,{method:body?'POST':'GET',credentials:'same-origin',redirect:'error',signal:controller.signal,headers:{Accept:'application/json',...(session.cookie?{Cookie:session.cookie}:{}),...(body?{'Content-Type':'application/json','X-Bello-Mobile':'1'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  if(response.status===401||response.status===403)throw new StaffSessionError('業販一覧の利用権限を確認してください。');
  if(!response.ok){if(body&&response.status>=400&&response.status<500)throw new WholesaleRejectedError('保存は受け付けられませんでした。最新情報を読み込み、権限と選択内容を確認してください。');throw new Error('WHOLESALE_UNAVAILABLE');}
  return {value:await response.json(),cookie:session.cookie};
 }finally{clearTimeout(timer);}
}
export const wholesalePorts:WholesalePorts={
 importSelection:async recovery=>(await wholesaleRequest(recovery,'/selection')).value,
 recovery:async owner=>{const current=await authenticatedSession();if(current.owner!==owner)throw new StaffSessionError('ログインした担当者が変わりました。');return wholesaleRecoveryStore(AsyncStorage,owner);},
 newMutationId:()=>{throw new Error('Mutation ID must be provided by the app');},
 load:async()=>{
  const {value,cookie}=await wholesaleRequest(),data=value as WholesaleData;
  if(!Array.isArray(data?.items)||typeof data.canEdit!=='boolean'||!Array.isArray(data.warnings))throw new Error('WHOLESALE_INVALID_RESPONSE');
  return {...data,authenticatedImageOrigin:API_ORIGIN,items:data.items.map(item=>({...item,imageUrl:item.imageUrl?new URL(item.imageUrl,API_ORIGIN).href:null})),...(cookie?{imageHeaders:{Cookie:cookie}}:{})};
 },
 save:async request=>{
  if(!mobileWritesEnabled())throw new WholesaleRejectedError('このアプリの保存機能は現在利用できません。');
  const {value}=await wholesaleRequest(request),result=value as WholesaleSaveResult;
  if(!Array.isArray(result?.results)||result.results.some(r=>!['saved','already','failed','unknown'].includes(r.status)))throw new Error('WHOLESALE_INVALID_RESULT');
  return result;
 },
};

const isWeb = Platform.OS === "web";
// The web app is served by BELLO itself and uses its existing authenticated session.
export const API_ORIGIN = isWeb && typeof window !== "undefined" ? window.location.origin : "https://claude-inventory-management-system-5vbvc7.d4hkkg7dty2du.amplifyapp.com";
interface MobileConfig { auth: { userPoolId: string; userPoolClientId: string }; contractVersion: number; writesEnabled: boolean }
export interface InventoryResponse { owner: string; role: "ADMIN" | "EDITOR" | "VIEWER"; items: InventoryItem[]; imagesDeferred?: boolean; hasMore: boolean; nextOffset?: number; total?: number | null; totalQuantity?: number | null; fetchedAt: string }
export interface MobileSession { owner: string; role: "ADMIN" | "EDITOR" | "VIEWER"; features: MobileFeatures }
const configKey = `bello.mobile-config.${API_ORIGIN}`;
const secureTokens = new SecureTokenStorage();
let configured: MobileConfig | null = null;
export class StaffSessionError extends Error {}

export async function readFinance(expectedOwner:string):Promise<FinanceView> {
 const session=await authenticatedSession();
 if(session.owner!==expectedOwner)throw new StaffSessionError('ログインした担当者が変わりました。');
 const value=await jsonRequest('/api/mobile/finance',session.cookie);
 if(!value||typeof value!=='object'||(value as {owner?:string}).owner!==expectedOwner)throw new StaffSessionError('ログイン状態を確認してください。');
 const current=await authenticatedSession();
 if(current.owner!==expectedOwner)throw new StaffSessionError('ログインした担当者が変わりました。');
 return readFinanceEnvelope(value,expectedOwner);
}

async function jsonRequest(path: string, cookie?: string, retry = false): Promise<unknown> {
  try {
    return await readJson(`${API_ORIGIN}${path}`, {
      headers: { Accept: "application/json", ...(cookie ? { Cookie: cookie } : {}) },
      credentials: "same-origin", redirect: "error",
    }, { retry, fetcher: monitoredFetch });
  } catch (error) {
    if (error instanceof ReadHttpError) {
      if (error.status === 401 || error.status === 403) throw new StaffSessionError(error.status === 401 ? "ログインが必要です。" : "スタッフ用アプリの利用権限がありません。");
      throw new InventoryReadError(error.status === 404 ? "not_found" : "unavailable");
    }
    throw error;
  }
}

function isConfig(raw: unknown): raw is MobileConfig {
  const value = raw as MobileConfig | null;
  return value?.contractVersion === 1 && typeof value.auth?.userPoolId === "string" &&
    typeof value.auth?.userPoolClientId === "string" && typeof value.writesEnabled === "boolean";
}

export async function configureMobileAuth(online: boolean): Promise<void> {
  if(configured)return;
  let candidate: unknown=null;
  const cached=await AsyncStorage.getItem(configKey).catch(()=>null);
  if(cached){try{const parsed=JSON.parse(cached);if(isConfig(parsed.value)&&Number.isFinite(parsed.until)&&parsed.until>Date.now())candidate=parsed.value;}catch{/* corrupt cache is refetched */}}
  if (!candidate&&online) {
    candidate = await jsonRequest("/api/mobile/config");
    if (!isConfig(candidate)) throw new Error("アプリの接続設定を取得できませんでした。");
    // Public pool identifiers only. Permissions and tokens are never cached here.
    void AsyncStorage.setItem(configKey, JSON.stringify({value:candidate,until:Date.now()+86400000})).catch(()=>{});
  }
  if (!isConfig(candidate)) throw new Error("【圏外です】初回は通信できる場所でログインしてください。");
  configured = candidate;
  Amplify.configure({ Auth: { Cognito: candidate.auth } }, { ssr: isWeb });
  if (!isWeb) cognitoUserPoolsTokenProvider.setKeyValueStorage(secureTokens);
}

const authenticationFlight=singleFlight(async () => {
  if (!configured) throw new Error("ログインが必要です。");
  const [session, user] = await Promise.all([fetchAuthSession(), getCurrentUser()]);
  const accessToken = session.tokens?.accessToken;
  const idToken = session.tokens?.idToken;
  if (!accessToken || !idToken) throw new Error("ログインが必要です。");
  const username = accessToken.payload.username;
  if (typeof username !== "string") throw new Error("ログインが必要です。");
  const cookie = isWeb ? undefined : nativeSessionCookies({ clientId: configured.auth.userPoolClientId, username, accessToken: accessToken.toString(), idToken: idToken.toString() });
  return { cookie, owner: user.userId };
});
async function authenticatedSession(){return authenticationFlight.run();}

const mobileErrorReporter = createSystemErrorReporter({
  url: API_ORIGIN + '/api/system-errors',
  online: () => !isWeb || typeof navigator === 'undefined' || navigator.onLine !== false,
  headers: async () => {
    const session = await authenticatedSession();
    return { 'X-Bello-Mobile': '1', ...(session.cookie ? { Cookie: session.cookie } : {}) };
  },
});
export const reportMobileSystemError = (signal: SystemErrorSignal) => mobileErrorReporter(signal);
export function reportMobileRuntimeError(error: unknown, code: 'UI_RENDER_FAILED' | 'UI_UNHANDLED' = 'UI_UNHANDLED') {
  return mobileErrorReporter({ code, surface: isWeb ? 'web' : 'native', component: 'staff-app', operation: 'render', errorClass: safeErrorClass(error), digest: safeErrorDigest(error) });
}
async function monitoredFetch(...args: Parameters<typeof fetch>): Promise<Response> {
  const response = await fetch(...args);
  if (response.status >= 500) {
    try {
      const input=args[0], raw=typeof input==='string'?input:input instanceof URL?input.href:input.url;
      const url=new URL(raw,API_ORIGIN);
      if(url.origin===new URL(API_ORIGIN).origin &&
         (url.pathname.startsWith('/api/mobile/') || url.pathname.startsWith('/api/inventory/partner-catalog')) &&
         !['/api/mobile/config','/api/mobile/session'].includes(url.pathname)) {
        void mobileErrorReporter({ code:'API_SERVER_ERROR', surface:isWeb?'web':'native', component:'staff-app', operation:'request' });
      }
    } catch { /* The original response must remain usable even if reporting fails. */ }
  }
  return response;
}


async function catalogRequest(path: string, body?: unknown) {
  const session = await authenticatedSession();
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await monitoredFetch(API_ORIGIN + path, { method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: controller.signal,
      headers: { Accept: 'application/json', ...(session.cookie ? { Cookie: session.cookie } : {}), ...(body ? { 'Content-Type': 'application/json', 'X-Bello-Mobile': '1' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (response.status === 401 || response.status === 403) throw new StaffSessionError('管理者でログインし直してください。');
    if (response.status === 409) throw new CatalogSelectionError('conflict', '別の端末で更新されました。');
    const value = await response.json();
    if (!response.ok || value?.ok !== true) throw new CatalogSelectionError('unavailable', '共有内容を確認できませんでした。');
    return { value, cookie: session.cookie };
  } finally { clearTimeout(timer); }
}
export const partnerCatalogPorts: CatalogSelectionPorts = {
  wholesaleList: {
    load: async (scope) => {const {value,cookie}=await catalogRequest('/api/inventory/partner-catalog/wholesale'+(scope?'?scope=catalog':''));return {items:value.items.map((item:import('../../../lib/inventory/wholesaleList').WholesaleListItem)=>({...item,imageUrl:item.imageUrl?new URL(item.imageUrl,API_ORIGIN).href:null})),...(cookie?{imageHeaders:{Cookie:cookie}}:{})};},
    export: async (ids,scope) => {
      const session=await authenticatedSession(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),120000);
      try {
        const response=await monitoredFetch(API_ORIGIN+'/api/inventory/partner-catalog/wholesale'+(scope?'?scope=catalog':''),{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal,headers:{'Content-Type':'application/json','X-Bello-Mobile':'1',...(session.cookie?{Cookie:session.cookie}:{})},body:JSON.stringify({ids})});
        if(response.status===401||response.status===403)throw new StaffSessionError('管理者でログインし直してください。');
        if(!response.ok||!response.headers.get('Content-Type')?.includes('application/pdf'))throw Error('PDF_UNAVAILABLE');
        if(isWeb){const url=URL.createObjectURL(await response.blob());const anchor=document.createElement('a');anchor.href=url;anchor.download=scope?'BELLO-商品リスト.pdf':'BELLO-業者間商品リスト.pdf';anchor.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}
        else {const {File,Paths}=await import('expo-file-system'),sharing=await import('expo-sharing');if(!await sharing.isAvailableAsync())throw Error('SHARING_UNAVAILABLE');const file=new File(Paths.cache,(scope?'BELLO-catalog-':'BELLO-wholesale-')+Date.now()+'.pdf');file.write(new Uint8Array(await response.arrayBuffer()));try{await sharing.shareAsync(file.uri,{mimeType:'application/pdf',UTI:'com.adobe.pdf',dialogTitle:scope?'商品リスト':'業者間商品リスト'});}finally{if(file.exists)file.delete();}}
      } finally {clearTimeout(timer);}
    },
  },
  list: async () => (await catalogRequest('/api/inventory/partner-catalog')).value.grants as CatalogGrant[],
  read: async id => {
    const { value, cookie } = await catalogRequest('/api/inventory/partner-catalog/selection?id=' + encodeURIComponent(id));
    return { ...value, ...(cookie ? { imageHeaders: { Cookie: cookie } } : {}) } as CatalogSelectionData;
  },
  save: async (id, revision, selectedIds) => (await catalogRequest('/api/inventory/partner-catalog/selection', { id, revision, selectedIds })).value.grant as CatalogGrant,
  link: path => new URL(path, API_ORIGIN).href,
  copyLabel: isWeb ? 'リンクをコピー' : 'リンクを共有',
  copyNotice: isWeb ? '共有リンクをコピーしました。' : '共有メニューを閉じました。コピー・送信の結果は共有先で確認してください。',
  copy: async text => { if (isWeb) await navigator.clipboard.writeText(text); else return (await Share.share({ message: text, url: text })).action !== Share.dismissedAction; },
  open: async url => { await Linking.openURL(url); },
};

const permissionFlight=singleFlight(async ():Promise<MobileSession> => {
  const session = await authenticatedSession();
  const value = await jsonRequest("/api/mobile/session", session.cookie) as MobileSession | null;
  if (!value || value.owner !== session.owner || !["ADMIN", "EDITOR", "VIEWER"].includes(value.role) || !isMobileFeatures(value.features)) {
    throw new Error("アカウントの利用権限を確認できませんでした。");
  }
  return { owner: value.owner, role: value.role, features: { ecListing: value.features.ecListing, sales: value.features.sales } };
});
export async function readMobileSession(): Promise<MobileSession> {return permissionFlight.run();}

function inventoryParams(input: InventorySearchInput): URLSearchParams {
  const params = new URLSearchParams();
  if (input.q) params.set("q", input.q);
  if (input.category) params.set("category", input.category);
  if (input.categoryIds?.length) params.set("categoryIds", JSON.stringify(input.categoryIds));
  if (input.offset) params.set("offset", String(input.offset));
  if (input.advanced?.conditions.length) params.set("advanced",JSON.stringify(input.advanced));
  if (input.sort) params.set("sort",JSON.stringify(input.sort));
  return params;
}

export async function readInventory(input: InventorySearchInput = {}): Promise<InventoryResponse> {
  const session = await authenticatedSession();
  const params = inventoryParams(input);
  params.set("images", "deferred");
  const value = await jsonRequest(`/api/mobile/inventory?${params}`, session.cookie, true) as InventoryResponse;
  if (value.owner !== session.owner || !["ADMIN", "EDITOR", "VIEWER"].includes(value.role) || !Array.isArray(value.items) || !value.items.every(isInventoryItem)) {
    throw new Error("在庫データを確認できませんでした。");
  }
  return value;
}

export async function readInventorySearchCatalog():Promise<InventoryItem[]> {
  const session=await authenticatedSession();
  const value=await jsonRequest('/api/mobile/search-catalog',session.cookie) as {owner?:string;items?:InventoryItem[]};
  if(value.owner!==session.owner||!Array.isArray(value.items)||value.items.length>20000||!value.items.every(isInventoryItem))throw new Error('検索用の商品情報を確認できませんでした。');
  return value.items;
}

export async function syncInventorySearchCatalog(hashes?:string[],fresh=false):Promise<CatalogDelta>{
 const session=await authenticatedSession();
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
 try{
  const response=await monitoredFetch(`${API_ORIGIN}/api/mobile/search-catalog`,{method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',signal:controller.signal,
   headers:{Accept:'application/json','Content-Type':'application/json',...(session.cookie?{Cookie:session.cookie}:{})},body:JSON.stringify({hashes,fresh})});
  if(!response.ok)throw new ReadHttpError(response.status);
  const value=await response.json() as CatalogDelta&{owner?:string};
  if(value.owner!==session.owner)throw new StaffSessionError('ログインが必要です。');
  return value;
 }catch(error){
  if(error instanceof ReadHttpError&&(error.status===401||error.status===403))throw new StaffSessionError('ログインまたは端末の利用権限を確認してください。');
  throw error;
 }finally{clearTimeout(timer);}
}

export async function readInventoryThumbnails(ids: string[]): Promise<InventoryThumbnail[]> {
  if (!ids.length) return [];
  const session = await authenticatedSession();
  const params = new URLSearchParams({ images: "only", ids: ids.join(",") });
  const value = await jsonRequest(`/api/mobile/inventory?${params}`, session.cookie, true) as { owner?: string; items?: InventoryThumbnail[] };
  if (value?.owner !== session.owner || !Array.isArray(value.items) || !value.items.every(item =>
    typeof item?.id === "string" && typeof item.updatedAt === "string" &&
    (item.thumbnailUrl === null || (typeof item.thumbnailUrl === "string" && item.thumbnailUrl.startsWith("https://"))))) {
    throw new Error("商品画像を確認できませんでした。");
  }
  return value.items;
}

export async function clearLocalSession(): Promise<void> { authenticationFlight.clear();permissionFlight.clear();if (!isWeb) await secureTokens.clear(); }

export function mobileWritesEnabled(): boolean { return configured?.writesEnabled === true; }

export async function sellInventory(request:SoldOutRequest):Promise<SoldOutSaved> {
  if(!mobileWritesEnabled())throw new MobileSoldOutError('FORBIDDEN','在庫を編集する権限がありません。');
  const session=await authenticatedSession();
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),60000);
  try {
    const response=await monitoredFetch(`${API_ORIGIN}/api/mobile/inventory/${encodeURIComponent(request.inventoryId)}/sold-out`,{method:'POST',credentials:'same-origin',redirect:'error',signal:controller.signal,headers:{Accept:'application/json','Content-Type':'application/json','X-Bello-Mobile':'1',...(session.cookie?{Cookie:session.cookie}:{})},body:JSON.stringify(request)});
    const value=await response.json() as {ok?:boolean;code?:string;error?:string;owner?:string;mutationId?:string;result?:SoldOutResult};
    if(!response.ok||!value.ok)throw new MobileSoldOutError(value.code??(response.status===403?'FORBIDDEN':'UNCONFIRMED'),value.error??'登録結果を確認できません。同じ内容で再確認してください。');
    if(value.owner!==session.owner||value.mutationId!==request.mutationId||value.result?.sourceId!==request.inventoryId)throw Error('登録結果を確認できません。');
    const sold=await readInventoryDetail(value.result.soldId);
    const source=sold.id===request.inventoryId?sold:await readInventoryDetail(request.inventoryId);
    return {sold,source};
  }catch(error){throw error instanceof MobileSoldOutError?error:new MobileSoldOutError('UNCONFIRMED','登録結果を確認できません。同じ内容で「登録結果を再確認」を押してください。');}
  finally{clearTimeout(timeout);}
}

/** Explicit user save only. A timeout is uncertain and keeps the same mutation ID for reconciliation. */
export async function saveInventory(request: SaveRequest): Promise<InventoryItem> {
  if (!mobileWritesEnabled()) throw new InventoryWriteError("forbidden");
  let session: Awaited<ReturnType<typeof authenticatedSession>>;
  try { session = await authenticatedSession(); }
  catch { throw new InventoryWriteError("unauthorized"); }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await monitoredFetch(`${API_ORIGIN}/api/mobile/inventory/${encodeURIComponent(request.id)}`, {
      method: request.create ? "POST" : "PATCH", credentials: "same-origin", headers: { Accept: "application/json", "Content-Type": "application/json", "X-Bello-Mobile": "1", ...(session.cookie ? { Cookie: session.cookie } : {}) },
      body: JSON.stringify(request), signal: controller.signal, redirect: "error",
    });
    if (response.status === 401) throw new InventoryWriteError("unauthorized");
    if (response.status === 403) throw new InventoryWriteError("forbidden");
    if (response.status === 409) throw new InventoryWriteError("conflict");
    if (response.status === 422) {
      const failure=await response.json();
      if(failure.error==='BARCODE_INVALID') throw new InventoryWriteError('barcodeInvalid');
      if(failure.error==='ARRIVAL_RESERVED') throw new InventoryWriteError('arrivalReserved');
      if(failure.error==='OUTBOUND_RESERVED') throw new InventoryWriteError('outboundReserved');
      if(failure.error==='CATEGORY_INVALID') throw new InventoryWriteError('categoryInvalid');
    }
    if (response.status >= 400 && response.status < 500) throw new InventoryWriteError("server");
    if (!response.ok) throw new InventoryWriteError("uncertain");
    const value = await response.json();
    if (value?.owner !== session.owner || value?.mutationId !== request.mutationId || !isInventoryItem(value.item) ||
        value.item.id !== request.id || !value.item.detailLoadedAt) throw new InventoryWriteError("uncertain");
    return value.item;
  } catch (error) { throw error instanceof InventoryWriteError ? error : new InventoryWriteError("uncertain"); }
  finally { clearTimeout(timeout); }
}

export async function readInventoryDetail(id: string, deferPhotos = false): Promise<InventoryItem> {
  const timing = detailTiming('request');
  const session = await authenticatedSession();
  timing('authenticated');
  const value = await jsonRequest(`/api/mobile/inventory/${encodeURIComponent(id)}${deferPhotos ? '?photos=deferred' : ''}`, session.cookie) as { owner?: string; item?: unknown } | null;
  timing('response');
  if (!value || value.owner !== session.owner || !isInventoryItem(value.item) || value.item.id !== id || !value.item.detailLoadedAt) {
    throw new Error("商品詳細を確認できませんでした。");
  }
  return value.item;
}

export async function readInventoryGallery(id: string): Promise<InventoryGallery> {
  const session = await authenticatedSession();
  const value = await jsonRequest(`/api/mobile/inventory/${encodeURIComponent(id)}?photos=only`, session.cookie) as { owner?: string; gallery?: unknown } | null;
  if (!value || value.owner !== session.owner || !isInventoryGallery(value.gallery) || value.gallery.id !== id) {
    throw new Error('商品画像を確認できませんでした。');
  }
  return value.gallery;
}

export async function removeInventory(request: DeleteRequest): Promise<void> {
  if (!mobileWritesEnabled()) throw new InventoryWriteError("forbidden");
  let session: Awaited<ReturnType<typeof authenticatedSession>>;
  try { session = await authenticatedSession(); } catch { throw new InventoryWriteError("unauthorized"); }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await monitoredFetch(`${API_ORIGIN}/api/mobile/inventory/${encodeURIComponent(request.id)}`, {
      method: "DELETE", credentials: "same-origin", redirect: "error", signal: controller.signal,
      headers: { "Content-Type": "application/json", "X-Bello-Mobile": "1", ...(session.cookie ? { Cookie: session.cookie } : {}) }, body: JSON.stringify(request),
    });
    if (response.status === 401) throw new InventoryWriteError("unauthorized");
    if (response.status === 403) throw new InventoryWriteError("forbidden");
    if (response.status === 409) throw new InventoryWriteError("conflict");
    if (!response.ok) throw new InventoryWriteError("uncertain");
    const value = await response.json();
    if (value.owner !== session.owner || value.deletedId !== request.id) throw new InventoryWriteError("uncertain");
  } catch (error) { throw error instanceof InventoryWriteError ? error : new InventoryWriteError("uncertain"); }
  finally { clearTimeout(timeout); }
}

export async function readInventoryOptions(): Promise<InventoryOptions> {
  const session=await authenticatedSession();
  const value=await jsonRequest("/api/mobile/options",session.cookie,true) as InventoryOptions & {owner:string};
  if(value.owner!==session.owner||!Array.isArray(value.categories)||!Array.isArray(value.locations)||!Array.isArray(value.statuses)) throw new Error("選択肢を取得できませんでした。");
  return value;
}
export async function readFilterCategories():Promise<CategoryChoice[]> {
  const session=await authenticatedSession();
  const value=await jsonRequest('/api/mobile/options?scope=categories',session.cookie,true) as {owner:string;choices:unknown};
  if(value.owner!==session.owner||!validCategoryChoices(value.choices))throw new Error('カテゴリを取得できませんでした。');
  return value.choices;
}
export async function uploadInventoryPhoto(photo:PendingPhoto):Promise<UploadedPhoto> {
  if(!mobileWritesEnabled())throw new InventoryWriteError("forbidden");
  const session=await authenticatedSession(); const blob=await (await monitoredFetch(photo.uri)).blob();
  if(blob.size>3*1024*1024)throw new Error("写真が大きすぎます。");
  const controller=new AbortController(); const timeout=setTimeout(()=>controller.abort(),60000);
  try {
    const response=await monitoredFetch(API_ORIGIN+"/api/mobile/images",{method:"POST",credentials:"same-origin",redirect:"error",signal:controller.signal,
      headers:{"Content-Type":"image/jpeg","X-Bello-Mobile":"1","X-Photo-Id":photo.id,...(session.cookie?{Cookie:session.cookie}:{})},body:blob});
    if(!response.ok)throw new Error("写真を保存できませんでした。");
    const value=await response.json();
    if(value.owner!==session.owner||typeof value.storageKey!=="string")throw new Error("写真を確認できませんでした。");
    return {storageKey:value.storageKey,type:photo.type};
  } finally {clearTimeout(timeout);}
}
export async function readSales(year:number,month:number,items=false):Promise<SalesResponse> {
  const session=await authenticatedSession();
  const value=await jsonRequest('/api/mobile/sales?y='+year+'&m='+month+(items?'&items=1':''),session.cookie) as SalesResponse & {owner:string};
  if(value.owner!==session.owner)throw new Error("売上を取得できませんでした。");
  return value;
}
export async function readTurnover(signal?:AbortSignal) {
  const session=await turnoverSession(authenticatedSession);
  if(isWeb)return fetchBrowserTurnoverReport(session.owner,{origin:API_ORIGIN,signal,
    read:(path,requestSignal)=>monitoredFetch(API_ORIGIN+path,{method:'GET',credentials:'same-origin',redirect:'error',cache:'no-store',signal:requestSignal,headers:{Accept:'application/json'}})});
  const controller=new AbortController(),abort=()=>controller.abort();
  if(signal?.aborted)abort();
  signal?.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(abort,90000);
  try {
    return await fetchTurnoverReport(session.owner,(offset,snapshotToken)=>monitoredFetch(
      API_ORIGIN+'/api/mobile/sales/turnover?view=actuals&stockOffset='+offset+'&stockLimit=1000'+(snapshotToken?'&snapshotToken='+encodeURIComponent(snapshotToken):''),{
        method:'GET',credentials:'same-origin',redirect:'error',cache:'no-store',signal:controller.signal,
        headers:{Accept:'application/json',...(session.cookie?{Cookie:session.cookie}:{})}
      }));
  } finally {clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
export async function recalculateSales(signal?: AbortSignal): Promise<void> {
  const session = await authenticatedSession();
  await waitForSalesRefresh({ url: API_ORIGIN+'/api/mobile/sales/refresh', signal,
    headers: {'X-Bello-Mobile':'1', ...(session.cookie ? {Cookie:session.cookie} : {})},
    fetcher: async (url, init) => {
      const response = await monitoredFetch(url, init);
      if(response.ok) { const body = await response.clone().json(); if(body.owner !== session.owner) throw Error('ログイン状態を確認してください。'); }
      return response;
    },
  });
}

export const monthlyGoalsPorts: MonthlyGoalsPorts = {
  async load(month) {
    const session=await authenticatedSession();
    const value=await jsonRequest('/api/mobile/sales/goals?month='+encodeURIComponent(month),session.cookie,true) as Awaited<ReturnType<MonthlyGoalsPorts['load']>>&{owner:string};
    if(value.owner!==session.owner||value.month!==month||!validGoalMonth(value.month)||!Number.isSafeInteger(value.revision)||value.revision<0||typeof value.canManage!=='boolean'||(value.goals!==null&&!validGoals(value.goals)))throw Error('目標を確認できませんでした。');
    return value;
  },
  async save(month,expectedRevision,goals) {
    if(!mobileWritesEnabled())throw Error('この環境では保存できません。');
    const session=await authenticatedSession(),controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),20000);
    try {
      const response=await monitoredFetch(API_ORIGIN+'/api/mobile/sales/goals',{method:'PUT',credentials:'same-origin',redirect:'error',signal:controller.signal,
        headers:{'Content-Type':'application/json','X-Bello-Mobile':'1',...(session.cookie?{Cookie:session.cookie}:{})},body:JSON.stringify({month,expectedRevision,goals})});
      const value=await response.json();
      if(!response.ok)throw Error(value.error||'保存結果を確認できません。再読込してください。');
      if(value.owner!==session.owner||value.month!==month||value.revision!==expectedRevision+1||!validGoals(value.goals))throw Error('保存結果を確認できません。再読込してください。');
      return value;
    }finally{clearTimeout(timeout);}
  },
};
async function readAnalysis<T>(input:AnalysisTransport):Promise<T> {
  const session = await authenticatedSession();
  const controller = new AbortController();
  const timeout = setTimeout(()=>controller.abort(),20_000);
  try {
    const response = await monitoredFetch(API_ORIGIN+'/api/mobile/sales/analysis',{
      method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',signal:controller.signal,
      headers:{Accept:'application/json','Content-Type':'application/json','X-Bello-Mobile':'1',...(session.cookie?{Cookie:session.cookie}:{})},
      body:JSON.stringify(input),
    });
    if (!response.ok) throw new Error('集計情報を取得できませんでした。');
    const envelope = await response.json() as {owner?:string;result?:T};
    if (envelope.owner!==session.owner || !envelope.result) throw new Error('集計情報を確認できませんでした。');
    return envelope.result;
  } finally {
    clearTimeout(timeout);
  }
}
export const readInventoryAnalysis:AnalysisPorts = {
  load:request=>readAnalysis<AnalysisResult>({operation:'summary',request}),
  drill:request=>readAnalysis<DetailResult>({operation:'detail',request}),
};

type QuantityPlanningAction =
  | { action: "calculate"; conditions: QuantityPlanningConditions }
  | ({ action: "save" } & QuantityPlanningSaveRequest);

async function quantityPlanningRequest<T extends QuantityPlanningReadResult | QuantityPlanningCalculationResult>(
  id: string, action?: QuantityPlanningAction,
): Promise<T> {
  const session = await authenticatedSession();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await monitoredFetch(`${API_ORIGIN}/api/mobile/inventory/${encodeURIComponent(id)}/quantity-planning`, {
      method: action ? "POST" : "GET",
      credentials: "same-origin", redirect: "error", cache: "no-store", signal: controller.signal,
      headers: {
        Accept: "application/json", "X-Bello-Mobile": "1",
        ...(action ? { "Content-Type": "application/json" } : {}),
        ...(session.cookie ? { Cookie: session.cookie } : {}),
      },
      body: action ? JSON.stringify(action) : undefined,
    });
    if (response.status === 401) throw new StaffSessionError("ログインが必要です。");
    const envelope = await response.json() as { owner?: string; result?: T };
    if (envelope.owner !== session.owner || !envelope.result) {
      if (response.status === 403) throw new StaffSessionError("スタッフ用アプリの利用権限がありません。");
      throw new Error("適正数量の応答を確認できませんでした。");
    }
    return envelope.result;
  } finally {
    clearTimeout(timeout);
  }
}

export const inventoryQuantityPlanning: QuantityPlanningPorts = {
  read: id => quantityPlanningRequest<QuantityPlanningReadResult>(id),
  calculate: (id, conditions) => quantityPlanningRequest<QuantityPlanningCalculationResult>(id, { action: "calculate", conditions }),
  save: (id, request) => mobileWritesEnabled()
    ? quantityPlanningRequest<QuantityPlanningReadResult>(id, { action: "save", ...request })
    : Promise.resolve({ status: "forbidden", message: "計算結果を保存する権限がありません。" }),
};

export async function readInventoryValue(month?:string):Promise<import('../../../lib/inventory/inventoryValue').InventoryValueView> {
  const session=await authenticatedSession();
  const value=await jsonRequest('/api/mobile/sales?view=inventory'+(month?'&month='+encodeURIComponent(month):''),session.cookie) as {owner:string;inventory:import('../../../lib/inventory/inventoryValue').InventoryValueView};
  if(value.owner!==session.owner)throw new Error('在庫金額を取得できませんでした。');
  return value.inventory;
}

export async function removeInventoryPhotoAsset(id:string,photoId:string):Promise<void>{
 if(!mobileWritesEnabled())throw new Error('写真を削除する権限がありません。');
 const session=await authenticatedSession();const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),20000);
 try{const response=await monitoredFetch(API_ORIGIN+'/api/mobile/inventory/'+encodeURIComponent(id)+'/photos/'+encodeURIComponent(photoId),{method:'DELETE',credentials:'same-origin',redirect:'error',signal:controller.signal,headers:{'X-Bello-Mobile':'1',...(session.cookie?{Cookie:session.cookie}:{})}});
 const result=await response.json();if(!response.ok)throw new Error(result.message||'写真を削除できませんでした。ログインと通信を確認してください。');
 if(result.owner!==session.owner||result.deletedId!==photoId)throw new Error('削除結果を確認できません。詳細を開き直してください。');
 }finally{clearTimeout(timeout);}
}

export async function checkSplitBarcode(barcode:string,excludeId:string):Promise<number>{
 const page=await readInventory({advanced:{combinator:'AND',conditions:[{id:'split-barcode',field:'barcode',operator:'equals',value:barcode}]}});
 return Math.max(0,(page.total??page.items.length)-(page.items.some(i=>i.id===excludeId)?1:0));
}
export async function splitInventory(request:StockSplitRequest):Promise<StockSplitSaved>{
 if(!mobileWritesEnabled())throw new StockSplitError('FORBIDDEN','在庫を分ける権限がありません。');
 const session=await authenticatedSession(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60000);
 try{
  const response=await monitoredFetch(API_ORIGIN+'/api/mobile/inventory/'+encodeURIComponent(request.inventoryId)+'/split',{method:'POST',credentials:'same-origin',redirect:'error',signal:controller.signal,headers:{'Content-Type':'application/json','X-Bello-Mobile':'1',...(session.cookie?{Cookie:session.cookie}:{})},body:JSON.stringify(request)});
  const value=await response.json() as {ok?:boolean;code?:StockSplitError['code'];error?:string;owner?:string;mutationId?:string;result?:StockSplitResult};
  if(!response.ok||!value.ok)throw new StockSplitError(value.code??'UNCONFIRMED',value.error??'保存結果を確認できません。');
  if(value.owner!==session.owner||value.mutationId!==request.mutationId||value.result?.sourceId!==request.inventoryId)throw Error('保存結果を確認できません。');
  const [source,split]=await Promise.all([readInventoryDetail(value.result.sourceId),readInventoryDetail(value.result.splitId)]);
  return {source,split};
 }catch(e){throw e instanceof StockSplitError?e:new StockSplitError('UNCONFIRMED','保存結果を確認できません。同じ内容で結果を再確認してください。');}
 finally{clearTimeout(timer);}
}
