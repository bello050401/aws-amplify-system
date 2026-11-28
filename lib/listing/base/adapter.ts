import "server-only";
import { getAccessToken, isBaseConnected, BaseNotConnectedError } from "@/lib/base/oauth";
import { BaseListingApiError, classifyBaseHttpStatus } from "./errors";
import { assertExternalWriteAllowed } from "@/lib/integrations/writeGuard";
import type { ListingDraftRecord } from "../types";
import { commonChannelPrice } from '../commonSettings';
import { formatDescriptionForChannel } from "../descriptionFormat";
import { fetchWithTimeout } from "@/lib/http/fetchWithTimeout";
import { parseBaseItemVisibility } from "./visibility";
import { assertBasePrivateTestWrite } from "./privateTestGuard";

/**
 * この経路の外部呼び出し。応答が返らないまま固まらないよう上限を持つ
 * （2026-09-04 健全化 PHASE 8 — lib/http/fetchWithTimeout.ts）。
 * どこが時間切れになったのかがログで分かるよう、名前を付けて渡す。
 */
const fetchExternal = (input: string | URL | Request, init?: RequestInit) =>
  fetchWithTimeout(input, init, { label: "BASE API" });


/**
 * BELLO統合業務OS 第二次完全完遂指示(2026-08-30) §4: BASE
 * (thebase.in)への実際の商品作成/編集。
 *
 * 【前回ラウンドの誤り】「BASEは特集ページ生成専用の別システムだから
 * 対象外」と判断していたが、これは誤りだった — BASEはshop側の商品を
 * 作成・編集できる公式APIを実際に公開しており(WebSearchで確認:
 * https://docs.thebase.in/docs/api/items/add ,
 * https://docs.thebase.in/docs/api/items/edit
 * — POST、title/detail/price/stock/visible等のフィールド名を確認)、
 * Mercari Shopsと同格の「Channel Listing先」として扱える。
 *
 * 【再利用した既存資産】OAuth2のトークン取得・自動リフレッシュは
 * lib/base/oauth.ts(Feature-page生成機能が既に使っている、
 * BaseOAuthTokenをAmplify Dataへ永続化する実装)をそのまま再利用する
 * — 同じBASEショップアカウントへの接続なので、Secrets Manager等を
 * 新設する理由が無い(§26「既存実装を監査して再利用する」)。
 *
 * 【今回の実装範囲、正直に】items/add(商品作成)・items/edit(価格/
 * 在庫/公開状態の更新)のみ。画像アップロード用のエンドポイント
 * (BASEには商品画像追加の別API/multipart手順が存在する可能性が高い
 * が、このsandbox環境のWebFetchがdocs.thebase.inへ到達できず
 * (egress proxyでEGRESS_BLOCKED)、正確なエンドポイント名・
 * multipart構造を確認できなかった)は未実装 — 画像無しで商品自体は
 * 作成できる(BASE商品ページ側で後から画像を追加する運用を想定)。
 * これは§155の「実装範囲を縮小しない」に抵触しないよう明記する:
 * 商品テキスト情報の作成・更新は完全に動作するが、画像同期は
 * 次のステップとして残っている。
 */

const API_BASE = "https://api.thebase.in/1";

async function baseApiCall<T>(path: string, params: Record<string, string | number>, privateTestWrite = false, manual = false): Promise<T> {
  // このファイルの呼び出しは items/add と items/edit の2つだけで、
  // どちらもBASE側の実データを変える。読み取りは lib/base/client.real.ts
  // が別に持っているので、ここを通るものは全部「書き込み」でよい。
  // 関門はトークン取得より前に置く —— 遮断されるのに認証だけ走るのは
  // 無駄だし、失敗の理由も分かりにくくなる。
  if (manual) {
    // Separate opt-in for confirmed staff operations; never enables scheduled pricing.
    const visibility = path === "/items/edit" && Object.keys(params).sort().join(",") === "item_id,visible" && [0, 1].includes(Number(params.visible));
    const stockOnly=path==='/items/edit'&&['item_id,stock','item_id,stock,title'].includes(Object.keys(params).sort().join(','))&&Number.isSafeInteger(params.stock)&&Number(params.stock)>=0&&Number(params.stock)<=100000&&(params.title===undefined||typeof params.title==='string'&&params.title.trim().length>0&&params.title.length<=1000);
    const priceOnly=path==='/items/edit'&&Object.keys(params).sort().join(',')==='item_id,price'&&Number.isSafeInteger(params.price)&&Number(params.price)>0;
    const image = path === "/items/add_image" && Object.keys(params).sort().join(",") === "image_no,image_url,item_id" && Number.isInteger(Number(params.image_no)) && Number(params.image_no) >= 1 && Number(params.image_no) <= 20;
    const removeImage = path === "/items/delete_image" && Object.keys(params).sort().join(",") === "image_no,item_id" && Number.isInteger(Number(params.image_no)) && Number(params.image_no) >= 1 && Number(params.image_no) <= 20;
    const content = path === "/items/edit" && Object.keys(params).sort().join(",") === "detail,item_id,price,stock,title" && typeof params.title === "string" && params.title.trim().length > 0 && Number.isSafeInteger(params.price) && Number(params.price) > 0 && Number.isSafeInteger(params.stock) && Number(params.stock) >= 0;
    const privateAdd = path === "/items/add" && Object.keys(params).sort().join(",") === "detail,price,stock,title,visible" && params.visible === 0;
    const category = path === '/item_categories/add' && Object.keys(params).sort().join(',') === 'category_id,item_id' && /^[1-9][0-9]*$/.test(String(params.category_id));
    const removeCategory = path === '/item_categories/delete' && Object.keys(params).join(',') === 'item_category_id' && /^[1-9][0-9]*$/.test(String(params.item_category_id));
    if (process.env.BASE_MANUAL_LISTING_ENABLED !== "1" || (!priceOnly && !stockOnly && !visibility && !image && !removeImage && !content && !privateAdd && !category && !removeCategory) || (!privateAdd && !removeCategory && !/^[1-9][0-9]*$/.test(String(params.item_id))))
      throw new BaseListingApiError("CONFIG_REQUIRED", "BASEの一覧からの出品操作が有効になっていません。");
  } else if (privateTestWrite) {
    try { assertBasePrivateTestWrite(path, params); }
    catch { throw new BaseListingApiError("CONFIG_REQUIRED", "BASEの非公開テスト登録が有効になっていません。"); }
  } else {
    assertExternalWriteAllowed("BASE", path.replace(/^\//, ""));
  }

  let token: string;
  try {
    token = await getAccessToken();
  } catch (err) {
    if (err instanceof BaseNotConnectedError) throw new BaseListingApiError("NOT_CONNECTED", err.message);
    throw new BaseListingApiError("CONFIG_REQUIRED", err instanceof Error ? err.message : String(err));
  }

  let res: Response;
  try {
    res = await fetchExternal(`${API_BASE}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)]))),
      cache: "no-store",
    });
  } catch (err) {
    throw new BaseListingApiError("NETWORK_ERROR", err instanceof Error ? err.message : String(err));
  }

  const text = await res.text();
  if (!res.ok) throw classifyBaseHttpStatus(res.status, text);

  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new BaseListingApiError("UNKNOWN_REMOTE_ERROR", `Expected JSON, got: ${text.slice(0, 300)}`);
  }
  // BASE can return an application error with an otherwise successful HTTP response.
  if (payload && typeof payload === "object" && ("error" in payload || "errors" in payload))
    throw new BaseListingApiError("REMOTE_VALIDATION_ERROR", text.slice(0, 300));
  return payload as T;
}

export interface BaseListingInput {
  draft: ListingDraftRecord;
  overrideTitle?: string | null;
  overrideDescription?: string | null;
  overridePrice?: number | null;
  quantity: number;
}

export interface BaseListingResult {
  externalProductId: string;
  visibility: "PRIVATE" | "PUBLIC" | "UNKNOWN";
}

/** §4: items/add — 商品を新規作成する。確認済みフィールド名(title/detail/price/stock/visible)のみ送る。 */
export async function createBaseProduct(input: BaseListingInput, manual = false): Promise<BaseListingResult> {
  const title = input.overrideTitle?.trim() || input.draft.title;
  // §25 チャネル別formatter を通す。共通の商品説明は書き換えず、送信用の
  // 文字列だけをここで作る(改行の正規化・制御文字の除去)。
  const detail = formatDescriptionForChannel(
    input.overrideDescription?.trim() || input.draft.description || "",
    "BASE",
  ).text;
  const price = commonChannelPrice(input.draft,'BASE',input.overridePrice);
  if (!title) throw new BaseListingApiError("REMOTE_VALIDATION_ERROR", "タイトルが空です。");
  if (price == null || price <= 0) throw new BaseListingApiError("REMOTE_VALIDATION_ERROR", "価格が未設定です。");

  const data = await baseApiCall<{ item?: { item_id?: string | number }; item_id?: string | number }>("/items/add", {
    title,
    detail,
    price,
    stock: input.quantity,
    // BASE defaults to visible=1 if omitted. New items must always start hidden.
    visible: 0,
  }, !manual, manual);
  const itemId = data.item?.item_id ?? data.item_id;
  if (!itemId) throw new BaseListingApiError("UNKNOWN_REMOTE_ERROR", `item_idがレスポンスに含まれていません: ${JSON.stringify(data)}`);
  const externalProductId = String(itemId);
  let visibility: BaseListingResult["visibility"] = "UNKNOWN";
  try {
    if (await getBaseProductVisibility(externalProductId)) {
      visibility = "PUBLIC";
      // If BASE ignored visible=0, immediately request non-display again.
      await baseApiCall("/items/edit", { item_id: externalProductId, visible: 0 }, !manual, manual);
      visibility = await getBaseProductVisibility(externalProductId) ? "PUBLIC" : "PRIVATE";
    } else {
      visibility = "PRIVATE";
    }
  } catch {
    // Keep the returned ID so an uncertain response cannot create duplicates.
  }
  return { externalProductId, visibility };
}

export interface BaseUpdateInput {
  itemId: string;
  price?: number;
  stock?: number;
  visible?: boolean;
}

/** §4/§6: items/edit — 既存商品の価格・在庫・公開状態を更新する(Pricing Rule Engineの実送信先としても使う)。 */
export async function updateBaseProduct(input: BaseUpdateInput): Promise<void> {
  const params: Record<string, string | number> = { item_id: input.itemId };
  if (input.price !== undefined) params.price = input.price;
  if (input.stock !== undefined) params.stock = input.stock;
  if (input.visible !== undefined) params.visible = input.visible ? 1 : 0;
  await baseApiCall<unknown>("/items/edit", params);
}

/** Read the authoritative BASE visibility after a write; unknown values never count as hidden. */
export async function getBaseProductVisibility(itemId: string): Promise<boolean> {
  if (!/^[1-9][0-9]*$/.test(itemId)) throw new BaseListingApiError("REMOTE_VALIDATION_ERROR", "BASE商品IDが不正です。");
  const token = await getAccessToken();
  let response: Response;
  try {
    response = await fetchExternal(`${API_BASE}/items/detail/${itemId}`, {
      headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
    });
  } catch {
    throw new BaseListingApiError("NETWORK_ERROR", "BASE商品の公開状態を確認できませんでした。");
  }
  if (!response.ok) throw new BaseListingApiError("UNKNOWN_REMOTE_ERROR", "BASE商品の公開状態を確認できませんでした。");
  let payload: unknown;
  try { payload = await response.json(); } catch { throw new BaseListingApiError("UNKNOWN_REMOTE_ERROR", "BASE商品の応答が不正です。"); }
  try { return parseBaseItemVisibility(payload, itemId); }
  catch { throw new BaseListingApiError("UNKNOWN_REMOTE_ERROR", "BASE商品の公開状態を確認できませんでした。"); }
}

export { isBaseConnected };

export async function setManualBaseStock(itemId:string,stock:number,title?:string){
 if(!/^[1-9][0-9]*$/.test(itemId)||!Number.isSafeInteger(stock)||stock<0||stock>100000||title!==undefined&&(!title.trim()||title.length>1000))throw Error('BASEの数量・商品名を確認してください。');
 await baseApiCall('/items/edit',{item_id:itemId,stock,...(title!==undefined?{title}:{})},false,true);
}

async function readBaseCategoryLinks(itemId:string):Promise<{linkId:string;categoryId:string}[]> {
  if(!/^[1-9][0-9]*$/.test(itemId))throw new Error('BASE商品IDを確認してください。');
  const token=await getAccessToken();
  const response=await fetchExternal(`${API_BASE}/item_categories/detail/${itemId}`,{headers:{Authorization:`Bearer ${token}`},cache:'no-store'});
  if(!response.ok)throw new Error('BASEの商品カテゴリを確認できませんでした。');
  const data=await response.json() as {item_categories?:{item_category_id:unknown;item_id:unknown;category_id:unknown}[]};
  if(!Array.isArray(data.item_categories)||data.item_categories.some(r=>String(r.item_id)!==itemId||!/^[1-9][0-9]*$/.test(String(r.category_id))||!/^[1-9][0-9]*$/.test(String(r.item_category_id))))throw new Error('BASEの商品カテゴリの応答を確認できませんでした。');
  return data.item_categories.map(r=>({linkId:String(r.item_category_id),categoryId:String(r.category_id)}));
}

export async function readBaseProductCategories(itemId:string):Promise<string[]> {
  return (await readBaseCategoryLinks(itemId)).map(r=>r.categoryId);
}

/** Under a per-item claim: replace only the category previously managed by this common picker. */
export async function setManualBaseCategory(itemId:string,categoryId:string,previousCategoryId?:unknown):Promise<void>{
  if(!/^[1-9][0-9]*$/.test(categoryId))throw new Error('BASEの商品カテゴリを確認してください。');
  const before=await readBaseCategoryLinks(itemId);
  if(!before.some(r=>r.categoryId===categoryId))
    await baseApiCall('/item_categories/add',{item_id:itemId,category_id:categoryId},false,true);
  const previous=typeof previousCategoryId==='string'&&previousCategoryId!==categoryId
    ? before.filter(r=>r.categoryId===previousCategoryId):[];
  for(const link of previous)
    await baseApiCall('/item_categories/delete',{item_category_id:link.linkId},false,true);
  const after=await readBaseProductCategories(itemId);
  if(!after.includes(categoryId)||previous.some(r=>after.includes(r.categoryId)))throw new Error('BASEのカテゴリ保存を確認できませんでした。');
}

/** Called only after the role check, source comparison and per-item claim in manualLifecycle. */
export async function setManualBaseVisibility(itemId: string, visible: boolean): Promise<void> {
  await baseApiCall("/items/edit", { item_id: itemId, visible: visible ? 1 : 0 }, false, true);
}
export async function addManualBaseImage(itemId: string, index: number, imageUrl: string): Promise<string> {
  if (new URL(imageUrl).protocol !== "https:") throw Error("INVALID_IMAGE_URL");
  const result = await baseApiCall<{ item?: Record<string, unknown> }>("/items/add_image", { item_id: itemId, image_no: index, image_url: imageUrl }, false, true);
  const savedUrl = result.item?.[`img${index}_origin`];
  if (String(result.item?.item_id) !== itemId || typeof savedUrl !== "string" || !URL.canParse(savedUrl) || new URL(savedUrl).protocol !== "https:")
    throw new BaseListingApiError("UNKNOWN_REMOTE_ERROR", "BASEから画像の保存結果が返りませんでした。");
  return savedUrl;
}
export async function editManualBaseContent(itemId: string, content: {title:string;detail:string;price:number;stock:number}) {
  await baseApiCall("/items/edit", {item_id:itemId,...content}, false, true);
}
export async function editManualBasePrice(itemId:string,price:number){await baseApiCall('/items/edit',{item_id:itemId,price},false,true);}
export async function deleteManualBaseImage(itemId: string, index: number) {
  await baseApiCall("/items/delete_image", {item_id:itemId,image_no:index}, false, true);
}
