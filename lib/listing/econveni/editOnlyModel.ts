import {createHash} from 'node:crypto';
import type {HtmlForm,HtmlPage} from './httpSession';

export const EDIT_ONLY_FIELDS=['products_name','products_description','products_price','products_willprice','mercariShops_name','mercariShops_description','mercariShops_price','base_title','base_detail','base_price','fril_detail','explanation'] as const;
export type EditOnlyField=typeof EDIT_ONLY_FIELDS[number];
export type EditOnlyChanges=Partial<Record<EditOnlyField,string>>;
export type EditOnlyReview={productId:string;accountId:string;snapshotToken:string;fields:EditOnlyChanges;operationId?:string;loadedAt:string};
export type EditOnlyStatus='READY'|'VERIFIED'|'UNKNOWN'|'CONFLICT';
export type EditOnlyResult={ok:true;review:EditOnlyReview;status:EditOnlyStatus;message:string}|{ok:false;message:string};
export type EditOnlySnapshot={productId:string;accountId:string;form:HtmlForm;images:string[];fingerprint:string};
export class EditOnlyError extends Error {
 constructor(public readonly code:'INVALID_INPUT'|'CONTRACT_CHANGED'|'CONFLICT'|'VERIFY_REQUIRED'|'EXPIRED'){super(code);}
}
export const editOnlyProductId=(id:unknown):string=>{if(typeof id!=='string'||!/^\d{1,15}$/.test(id))throw new EditOnlyError('INVALID_INPUT');return id;};
export const editOnlyUuid=(id:unknown):string=>{if(typeof id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw new EditOnlyError('INVALID_INPUT');return id;};
export function exactObject(input:unknown,keys:string[]):Record<string,unknown>{
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.getPrototypeOf(input)!==Object.prototype||Object.keys(input).some(k=>!keys.includes(k)))throw new EditOnlyError('INVALID_INPUT');
 return input as Record<string,unknown>;
}
export function editOnlyChanges(input:unknown):EditOnlyChanges{
 const values=exactObject(input,[...EDIT_ONLY_FIELDS]);if(!Object.keys(values).length)throw new EditOnlyError('INVALID_INPUT');
 for(const [key,value] of Object.entries(values)){
  if(typeof value!=='string'||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value))throw new EditOnlyError('INVALID_INPUT');
  if(/price$/.test(key)){if(!/^(0|[1-9]\d{0,9})$/.test(value)||!Number.isSafeInteger(Number(value)))throw new EditOnlyError('INVALID_INPUT');}
  else if(/(?:name|title)$/.test(key)){if(!value.trim()||value.length>500||/[\r\n]/.test(value))throw new EditOnlyError('INVALID_INPUT');}
  else if(value.length>100000)throw new EditOnlyError('INVALID_INPUT');
 }
 return values as EditOnlyChanges;
}
const normal=(value:string)=>value.replace(/\r\n/g,'\n');
const counters=new Set(['txtCount1','txtCount2','txtCountMercari1','txtCountMercari2','txtCountMercariShops1','txtCountMercariShops2']);
// Observed normal edit form, including malformed-table controls and routing metadata.
// An unexpected control fails closed; exact names also prevent PHP scalar/array aliases.
const hiddenNames=new Set('users_id action yShopping_flg ebay_flg mercari_flg mercariShops_flg zenplus_flg rakuma_flg fril_flg paypayfleaFlag base_flg rakuten_flg bidders_flg mbok_flg majiok_flg referer products_id mode scop order_by query attribute_page status_yahoo'.split(' '));
const textNames=new Set('products_name txtCount1 txtCount2 products_quantity products_price products_lowerprice products_willprice products_maker products_url products_category articleNumber item_code name product_category original_price price sale_price headline relevant_links cart_related_items ship_weight release_date sale_period_start sale_period_end sale_limit meta_key meta_desc hidden_page brand_code yahoo_product_code product_code jan spec1 spec2 spec3 spec4 spec5 spec6 spec7 spec8 spec9 spec10 mercari_name txtCountMercari1 txtCountMercari2 mercari_category_id mercari_brand_name mercari_size mercari_price mercariShops_name txtCountMercariShops1 txtCountMercariShops2 mercariShops_categoryId mercariShops_brandId mercariShops_price fril_name fril_category_id fril_size_id fril_brand_id fril_sell_price base_title base_price base_stock'.split(' '));
const textareaNames=new Set('products_description products_size products_use products_newprice path YScaption abstract explanation additional1 additional2 additional3 sp_additional options inspections subcodes mercari_description mercariShops_description mercariShops_variants fril_detail base_detail variation variation_stock variation_identifier bikou'.split(' '));
const selectNames=new Set('yahoo_setting_id yahoo_information_id yShopping_setting_id mercari_item_condition mercari_setting_id mercariShops_condition mercariShops_setting_id fril_status fril_setting_id base_category[]'.split(' '));
/** DynamoDB maps have no property order; lists retain their exact order. */
function canonicalObject(value:unknown):unknown{
 if(Array.isArray(value))return value.map(canonicalObject);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,item])=>[key,canonicalObject(item)]));
 return value;
}
/** Preserve control multiplicity and unchecked values too: unrelated edits invalidate a review. */
export function editOnlyFingerprint(snapshot:Omit<EditOnlySnapshot,'fingerprint'>):string{
 // Character/byte counters are browser display helpers, recomputed when a page loads.
 // Keep their names/types/presence and preserve outgoing values, but compare actual titles.
 const form={...snapshot.form,fields:snapshot.form.fields.map(f=>({...f,value:counters.has(f.name)?'':normal(f.value)}))};
 // Select explicit material so a persisted snapshot's own fingerprint can never
 // enter the hash. Canonicalize map keys recursively, preserving every list.
 const material={productId:snapshot.productId,accountId:snapshot.accountId,form,images:snapshot.images};
 return createHash('sha256').update(JSON.stringify(canonicalObject(material))).digest('hex');
}
export function editOnlyView(snapshot:EditOnlySnapshot):EditOnlyChanges{
 const fields:EditOnlyChanges={};for(const f of snapshot.form.fields)if(EDIT_ONLY_FIELDS.includes(f.name as EditOnlyField))fields[f.name as EditOnlyField]=f.value;return fields;
}
export function editOnlyExpected(snapshot:EditOnlySnapshot,input:unknown):EditOnlySnapshot{
 const changes=editOnlyChanges(input),available=editOnlyView(snapshot);
 if(Object.keys(changes).some(key=>available[key as EditOnlyField]===undefined||snapshot.form.fields.find(f=>f.name===key)?.type==='hidden'))throw new EditOnlyError('INVALID_INPUT');
 if(Object.entries(changes).every(([key,value])=>normal(available[key as EditOnlyField]!)===normal(value!)))throw new EditOnlyError('INVALID_INPUT');
 const raw={productId:snapshot.productId,accountId:snapshot.accountId,images:snapshot.images,form:{...snapshot.form,fields:snapshot.form.fields.map(f=>Object.hasOwn(changes,f.name)?{...f,value:changes[f.name as EditOnlyField]!}:f)}};
 return {...raw,fingerprint:editOnlyFingerprint(raw)};
}
/** Only the fixed normal update form can supply preserved fields. Never accept a caller URL. */
export function validateEditOnlyForm(page:HtmlPage,form:HtmlForm,productId:string,accountId:string):void{
 const pageUrl=new URL(page.url),target=new URL(form.action);
 if(pageUrl.origin!=='https://smart.e-conveni.net'||pageUrl.pathname!=='/product.php'||pageUrl.hash||pageUrl.searchParams.get('action')!=='product_update'||pageUrl.searchParams.get('products_id')!==productId||[...pageUrl.searchParams.keys()].some(k=>!['action','products_id'].includes(k)||pageUrl.searchParams.getAll(k).length!==1)||target.href!=='https://img.e-conveni.net/smart/functions.php'||form.method!=='POST'||form.enctype!=='multipart/form-data')throw new EditOnlyError('CONTRACT_CHANGED');
 const identity:Record<string,string>={action:'product_update',products_id:productId,users_id:accountId};
 for(const [key,value]of Object.entries(identity)){const matches=form.fields.filter(f=>f.name===key);if(matches.length!==1||matches[0].value!==value||!['hidden','text'].includes(matches[0].type))throw new EditOnlyError('CONTRACT_CHANGED');}
 for(const f of form.fields){
  const expectedType=hiddenNames.has(f.name)?'hidden':textNames.has(f.name)?'text':textareaNames.has(f.name)?'textarea':selectNames.has(f.name)?'select':f.name==='object'?'checkbox':/^products_image(?:[2-9]|1\d|20)?$/.test(f.name)?'file':null;
  if(!expectedType||f.type!==expectedType||f.name!=='base_category[]'&&form.fields.filter(x=>x.name===f.name).length!==1)throw new EditOnlyError('CONTRACT_CHANGED');
  // Operation controls never travel with an update. File inputs are empty and omitted.
  if(f.name==='mode'){if(f.type!=='hidden'||f.value!==''||form.fields.filter(x=>x.name==='mode').length!==1)throw new EditOnlyError('CONTRACT_CHANGED');continue;}
  if(f.name!=='action'&&(/^(?:action|mode|cmd|command|operation|function)(?:\[.*\])?$/i.test(f.name)||/(?:delete|cancel|unlink|remove|exhibit|publish)/i.test(f.name)))throw new EditOnlyError('CONTRACT_CHANGED');
  if(f.type==='file'&&f.value||['submit','button','image','reset'].includes(f.type))throw new EditOnlyError('CONTRACT_CHANGED');
  if(EDIT_ONLY_FIELDS.includes(f.name as EditOnlyField)&&(form.fields.filter(x=>x.name===f.name).length!==1||!['text','textarea','number'].includes(f.type)))throw new EditOnlyError('CONTRACT_CHANGED');
 }
 if(!form.fields.some(f=>f.name==='products_name'))throw new EditOnlyError('CONTRACT_CHANGED');
}
