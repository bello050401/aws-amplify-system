import 'server-only';
import {randomUUID} from 'node:crypto';
import {editOnlyChanges,editOnlyExpected,editOnlyFingerprint,editOnlyProductId,editOnlyUuid,editOnlyView,EditOnlyError,type EditOnlyChanges,type EditOnlyResult,type EditOnlySnapshot} from './editOnlyModel';
import {EconveniHttpError} from './httpSession';

export type EditOnlyReceipt={pk:string;inventoryId:string;revision:number;updatedAt:string;actor:string;state:'REVIEW'|'PENDING'|'VERIFIED'|'CONFLICT';snapshotToken:string;expiresAt:number;before:EditOnlySnapshot;expected?:EditOnlySnapshot;operationId?:string;changes?:EditOnlyChanges};
export type EditOnlyStore={read():Promise<EditOnlyReceipt|null>;commit(previous:EditOnlyReceipt|null,next:EditOnlyReceipt,reserveSend?:boolean):Promise<EditOnlyReceipt>};
export type EditOnlySession={editOnlyProductSnapshot(id:string):Promise<EditOnlySnapshot>;updateOnlyProduct(before:EditOnlySnapshot,changes:EditOnlyChanges,reserve:()=>Promise<void>):Promise<void>};
export const editOnlyKey=(id:string)=>'ECONVENI#NATIVE_RECEIPT#EDIT_ONLY#'+editOnlyProductId(id);
export const editOnlyInventoryKey=(id:string)=>'edit-only-product-'+editOnlyProductId(id);
function result(record:EditOnlyReceipt,status:'READY'|'VERIFIED'|'UNKNOWN'|'CONFLICT'):EditOnlyResult{
 const snapshot=status==='VERIFIED'&&record.expected?record.expected:record.before;
 return {ok:true,status,review:{productId:snapshot.productId,accountId:snapshot.accountId,snapshotToken:record.snapshotToken,fields:editOnlyView(snapshot),loadedAt:record.updatedAt,operationId:record.operationId},message:status==='READY'?'現在の登録内容を読み込みました。変更内容を確認して保存してください。':status==='VERIFIED'?'保存後の全項目と画像を読み戻して確認しました。出品は実行していません。':status==='CONFLICT'?'保存内容の一致を確認できません。再送せず、読み戻しで確認してください。':'保存結果の確認が必要です。再送せず、読み戻しで確認してください。'};
}
function validateReceipt(record:EditOnlyReceipt,id:string){
 if(record.pk!==editOnlyKey(id)||record.inventoryId!==editOnlyInventoryKey(id)||record.before.productId!==id||record.expected&&record.expected.productId!==id)throw new EditOnlyError('CONTRACT_CHANGED');
}
/** The product receipt is independent of inventory bindings. It cannot grant publication authority. */
export class EditOnlyWorkflow{
 constructor(private readonly store:EditOnlyStore,private readonly session:EditOnlySession,private readonly actor:string){if(!actor)throw new EditOnlyError('INVALID_INPUT');}
 async load(productId:string):Promise<EditOnlyResult>{
  editOnlyProductId(productId);const previous=await this.store.read();
  if(previous){validateReceipt(previous,productId);if(previous.state==='PENDING'||previous.state==='CONFLICT')return result(previous,previous.state==='PENDING'?'UNKNOWN':'CONFLICT');}
  const before=await this.session.editOnlyProductSnapshot(productId);
  // Dynamo's existing item limit must be respected before any reservation or write.
  if(Buffer.byteLength(JSON.stringify(before),'utf8')>150000)throw new EditOnlyError('CONTRACT_CHANGED');
  const next:EditOnlyReceipt={pk:editOnlyKey(productId),inventoryId:editOnlyInventoryKey(productId),revision:previous?.revision??0,updatedAt:'',actor:this.actor,state:'REVIEW',snapshotToken:randomUUID(),expiresAt:Date.now()+20*60*1000,before};
  return result(await this.store.commit(previous,next),'READY');
 }
 async save(input:{productId:string;snapshotToken:string;changes:EditOnlyChanges;requestId:string}):Promise<EditOnlyResult>{
  const id=editOnlyProductId(input.productId),requestId=editOnlyUuid(input.requestId);editOnlyUuid(input.snapshotToken);const changes=editOnlyChanges(input.changes);
  let record=await this.store.read();if(!record)throw new EditOnlyError('EXPIRED');validateReceipt(record,id);
  // A second button press, another session, or an expired lease never grants another send.
  if(record.state==='PENDING'||record.state==='CONFLICT')return result(record,record.state==='PENDING'?'UNKNOWN':'CONFLICT');
  if(record.state==='VERIFIED'&&record.operationId===requestId)return result(record,'VERIFIED');
  if(record.state!=='REVIEW'||record.actor!==this.actor||record.snapshotToken!==input.snapshotToken||record.expiresAt<Date.now())throw new EditOnlyError('EXPIRED');
  const expected=editOnlyExpected(record.before,changes);let reserved=false;
  if(Buffer.byteLength(JSON.stringify({...record,expected,changes}),'utf8')>350000)throw new EditOnlyError('CONTRACT_CHANGED');
  try{
   await this.session.updateOnlyProduct(record.before,changes,async()=>{
    record=await this.store.commit(record,{...record!,state:'PENDING',operationId:requestId,expected,changes},true);reserved=true;
   });
  }catch(error){
   if(!reserved||error instanceof EconveniHttpError&&['AUTH_REQUIRED','ACCESS_DENIED','ADDITIONAL_AUTH'].includes(error.code))throw error;
   /* Uncertain remote writes are only read back, never resent. */
  }
  return this.reconcile(id,requestId);
 }
 async reconcile(productId:string,operationId:string):Promise<EditOnlyResult>{
  const id=editOnlyProductId(productId);editOnlyUuid(operationId);const record=await this.store.read();
  if(!record)throw new EditOnlyError('VERIFY_REQUIRED');validateReceipt(record,id);
  if(record.operationId!==operationId||!record.expected||!['PENDING','CONFLICT','VERIFIED'].includes(record.state))throw new EditOnlyError('VERIFY_REQUIRED');
  if(record.state==='VERIFIED')return result(record,'VERIFIED');
  let actual:EditOnlySnapshot;
  try{actual=await this.session.editOnlyProductSnapshot(id);}catch(error){
   // Persist authentication/access stops through the shared account wrapper.
   if(error instanceof EconveniHttpError&&['AUTH_REQUIRED','ACCESS_DENIED','ADDITIONAL_AUTH'].includes(error.code))throw error;
   return result(record,'UNKNOWN');
  }
  if(actual.accountId!==record.before.accountId)throw new EditOnlyError('CONTRACT_CHANGED');
  // Legacy receipts retain their original hash; compare complete canonical
  // material rather than trusting either persisted order-sensitive string.
  const state=editOnlyFingerprint(actual)===editOnlyFingerprint(record.expected)?'VERIFIED':'CONFLICT';
  const next=await this.store.commit(record,{...record,state});return result(next,state);
 }
}
