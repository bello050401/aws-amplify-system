import {preflightWholesaleMercari} from './wholesaleMercariStock';
import {finishWholesaleStock,readWholesaleFinish} from './wholesaleFinishServer';
import {WholesaleFinishUnconfirmed,wholesaleFinishFingerprint} from './wholesaleFinishCore';
import 'server-only';
import {createHash} from 'node:crypto';
import {createStockSplitService} from '@/lib/inventory/stockSplitCore';
import {StockSplitError} from '@/lib/inventory/stockSplitInput';
import {copySoldOutPhotos,discardSoldOutPhotos} from '@/lib/inventory/soldOutPhotos';
import {serverDataClient,inventoryAuthMode} from '@/lib/amplify/dataClient';
import {parseCustomFields} from '@/lib/inventory/customFieldsCodecCore';
import {candidateConfig} from '@/lib/saleCandidates/store';
import {wholesaleQuantityWrites} from './wholesaleQuantityQueue';
import {clearInventoryCountCache} from '@/lib/inventory/inventoryPage';
import {BatchGetCommand,GetCommand} from '@aws-sdk/lib-dynamodb';
import {inventoryDdb,inventoryTable,getInventoryRaw,persistInventoryWithCategories,type InventoryTransaction} from '@/lib/inventory/categoryPersistence';
import {inventoryCategoryIds} from '@/lib/inventory/categories';
import {listAllMasterEntries} from '@/lib/inventory/masters';
import {InventorySaveError} from '@/lib/inventory/conditionalUpdate';
import {readManualSync} from './econveni/manualSync';
import {readEconveniCatalog,ECONVENI_WORKFLOW_TABLE} from './econveni/runtimeStore';
import {manualLinkKey} from './econveni/manualSyncModel';
import {activeWholesaleBindings,wholesaleRow} from './wholesaleModel';
import type {WholesaleData,WholesaleSaveRequest,WholesaleSaveResult} from './wholesale';
import type {InventoryRole} from '@/lib/amplify/requireInventoryUser';
import {loadWholesaleRecentResults} from './wholesaleRecentServer';
import {wholesaleResultWrite} from './wholesaleRecentCore';
import {beginWholesaleRequest} from './wholesaleRequestJournal';

const editable=(role:InventoryRole)=>role==='ADMIN'||role==='EDITOR';
async function readReceipt<T>(read:()=>Promise<T>):Promise<T>{
 try{return await read();}catch{throw new WholesaleFinishUnconfirmed('前回の受付結果を取得できません。同じ受付内容で結果を確認してください。');}
}
async function context(){
 const [manual,flows,categories]=await Promise.all([readManualSync(),readEconveniCatalog(),listAllMasterEntries('Category')]);
 const wholesale=categories.filter(c=>c.isActive&&c.name.normalize('NFKC').trim()==='業者間');
 if(wholesale.length>1)throw Error('業者間カテゴリーが重複しています。設定を確認してください。');
 const normalSaleIds=categories.filter(c=>['販売中','出品中','出品待ち'].includes(c.name.normalize('NFKC').trim())).map(c=>c.id);
 return {manual,flows,wholesaleId:wholesale[0]?.id,normalSaleIds,...activeWholesaleBindings(manual,flows)};
}
export async function loadWholesale(role:InventoryRole,owner?:string):Promise<WholesaleData>{
 const ctx=await context(),ids=[...ctx.bindings.keys()],stock:Record<string,unknown>[]=[];
 const table=inventoryTable('Inventory');
 // Bound in batches to linked ACTIVE stock only. No Inventory scan or browser-wide inventory load.
 for(let i=0;i<ids.length;i+=100){let keys=ids.slice(i,i+100).map(id=>({id}));
  for(let attempt=0;keys.length&&attempt<4;attempt++){
   const r=await inventoryDdb.send(new BatchGetCommand({RequestItems:{[table]:{Keys:keys,ConsistentRead:true,
    ProjectionExpression:'id,#n,displayId,sku,updatedAt,purchasePrice,shippingCost,customFields,saleStartDate,saleEndDate,quantity,categoryId,categoryIds,deletedAt,isDeleted,listingPartition',ExpressionAttributeNames:{'#n':'name'}}}}));
   stock.push(...r.Responses?.[table]??[]);keys=(r.UnprocessedKeys?.[table]?.Keys??[]) as {id:string}[];
  }if(keys.length)throw Error('在庫情報の一部を取得できませんでした。再読み込みしてください。');
 }
 const items=stock.flatMap(s=>{const row=wholesaleRow(s,ctx.bindings.get(String(s.id))!.imageUrl,ctx.wholesaleId);return row?[row]:[];});
 const pending=stock.flatMap(item=>{const info=parseCustomFields(item.customFields)?.__belloWholesaleSplit as {jobId?:string}|undefined;return info?.jobId?[{inventoryId:String(item.id),id:info.jobId}]:[];});
 if(pending.length){const table=process.env.SALE_CANDIDATES_TABLE||candidateConfig().tableName;
  for(let i=0;i<pending.length;i+=100){const batch=pending.slice(i,i+100);const response=await inventoryDdb.send(new BatchGetCommand({RequestItems:{[table]:{Keys:batch.map(p=>({id:p.id})),ConsistentRead:true,ProjectionExpression:'id,#s,reason',ExpressionAttributeNames:{'#s':'state'}}}}));
   for(const selected of batch){const row=items.find(r=>r.id===selected.inventoryId),job=response.Responses?.[table]?.find(j=>j.id===selected.id);if(!row)continue;row.ecQuantityState=job?.state==='WHOLESALE_QUANTITY_DONE'?'DONE':job?.state==='WHOLESALE_QUANTITY_ATTENTION'?'ATTENTION':'PENDING';row.ecQuantityPending=row.ecQuantityState!=='DONE';row.ecQuantityMessage=row.ecQuantityState==='ATTENTION'?'EC数量反映を停止しています。販売先の数量と処理結果を確認してください。':row.ecQuantityState==='PENDING'?'EC数量反映は処理待ちです。再読込で結果を確認してください。':undefined;}
  }
 }
 const warnings:string[]=[];
 if(!ctx.wholesaleId)warnings.push('業者間カテゴリーが未設定です。設定で作成してから追加してください。');
 if(!ctx.manual.snapshot)warnings.push('eコンビニの同期情報がありません。EC出品で状態を取得してください。');
 const unavailable=ids.length-items.length;
 if(unavailable)warnings.push(`${unavailable}件は在庫が存在しない・売却済み・数量0等のため追加対象から除外しています。`);
 const recentResults=owner?await loadWholesaleRecentResults(role,owner,items).catch(()=>({items:[],hasMore:false,error:'直近の業販結果を取得できませんでした。再読み込みしてください。'})):undefined;
 return {items,recentResults,wholesaleCategoryId:ctx.wholesaleId,checkedAt:ctx.manual.snapshot?.checkedAt??null,snapshotVersion:ctx.manual.snapshot?.version??null,
  canEdit:editable(role)&&!!ctx.wholesaleId,unlinkedCount:ctx.unlinkedCount,ambiguousCount:ctx.ambiguousCount,warnings};
}
export function validWholesaleRequest(value:unknown):value is WholesaleSaveRequest{
 if(!value||typeof value!=='object')return false;const r=value as WholesaleSaveRequest;
 return typeof r.mutationId==='string'&&/^[a-zA-Z0-9_-]{8,100}$/.test(r.mutationId)&&typeof r.snapshotVersion==='string'&&r.snapshotVersion.length>0&&r.snapshotVersion.length<100&&
 Array.isArray(r.items)&&r.items.length>0&&r.items.length<=100&&new Set(r.items.map(v=>v?.id)).size===r.items.length&&r.items.every(v=>v&&typeof v.id==='string'&&/^[a-zA-Z0-9-]{8,80}$/.test(v.id)&&typeof v.expectedUpdatedAt==='string'&&Number.isFinite(Date.parse(v.expectedUpdatedAt))&&Number.isSafeInteger(v.quantity)&&v.quantity>=1&&v.quantity<=2147483647);
}
export async function saveWholesale(role:InventoryRole,actor:string,request:WholesaleSaveRequest,authorize:()=>Promise<boolean>=async()=>editable(role),options?:{resumeOnly:true}):Promise<WholesaleSaveResult>{
 if(!editable(role))throw Error('編集権限がありません。');
 if(!validWholesaleRequest(request))throw Error('選択内容を確認してください。一度に100件まで追加できます。');
 const results:WholesaleSaveResult['results']=[];
 let journal:Awaited<ReturnType<typeof beginWholesaleRequest>>;
 try{journal=await beginWholesaleRequest(actor,request,authorize,options?.resumeOnly===true);}
 catch(error){return {results:request.items.map(item=>({id:item.id,status:'unknown',message:error instanceof Error?error.message:'全件の受付記録を確認できないため、処理を開始していません。同じ受付で再確認してください。'}))};}
 let stopped=false;
 const recordResult=async(result:WholesaleSaveResult['results'][number])=>{
  try{results.push(await journal.complete(result));}
  catch{stopped=true;results.push({id:result.id,status:'unknown',message:'結果の受付記録を確認できません。次の商品は処理していません。同じ受付で結果を確認してください。'});}
 };
 let ctx:Awaited<ReturnType<typeof context>>;
 try{ctx=await context();if(!ctx.wholesaleId)throw Error('業者間カテゴリーを確認してください。');}
 catch(error){for(const item of request.items){if(stopped)results.push({id:item.id,status:'unknown',message:'受付記録の確認が必要です。この確認では処理していません。前回の結果は同じ受付で確認してください。'});else await recordResult({id:item.id,status:'unknown',message:error instanceof Error?error.message:'保存前の確認に失敗しました。'});}return {results};}
 const split=createStockSplitService({db:inventoryDdb,table:inventoryTable,copyPhotos:copySoldOutPhotos,discardPhotos:discardSoldOutPhotos,nextSku:async()=>{const r=await serverDataClient.mutations.generateInventorySku(inventoryAuthMode);if(!r.data||r.errors?.length)throw Error('管理番号を作成できませんでした。');return r.data;}});
 for(const selected of request.items){
  if(stopped){results.push({id:selected.id,status:'unknown',message:'前の商品で受付記録の確認が必要になったため、この確認では処理していません。前回の結果は同じ受付で確認してください。'});continue;}
  try{const known=await journal.before(selected.id);if(known){results.push(known);continue;}}
  catch{stopped=true;results.push({id:selected.id,status:'unknown',message:'処理開始の受付記録を確認できません。この商品と次の商品は新たに処理していません。同じ受付で確認してください。'});continue;}
  try{
   const digest=createHash('sha256').update(request.mutationId+':'+selected.id).digest('hex');
   const splitMutation=[digest.slice(0,8),digest.slice(8,12),digest.slice(12,16),digest.slice(16,20),digest.slice(20,32)].join('-');
   const splitRequest={inventoryId:selected.id,mutationId:splitMutation,expectedUpdatedAt:selected.expectedUpdatedAt,quantity:selected.quantity,damageNotes:'',barcode:'',photos:[]};
   const prior=(await readReceipt(()=>inventoryDdb.send(new GetCommand({TableName:inventoryTable('InventoryHistory'),Key:{id:'STOCK_SPLIT:'+splitMutation},ConsistentRead:true})))).Item;
   const splitOptions={wholesaleCategoryId:ctx.wholesaleId,normalSaleCategoryIds:ctx.normalSaleIds,receiptIdentity:request.snapshotVersion};
   if(prior){const r=await split(splitRequest,actor,splitOptions);await recordResult({id:selected.id,status:'saved',...r,message:`販売用${r.remainingQuantity}点・業者間用${r.splitQuantity}点に分割済みです。EC数量反映は一覧を再読込して確認してください。`});continue;}
   const categoryReceiptId='WHOLESALE_CATEGORY:'+splitMutation,categoryFingerprint=createHash('sha256').update(JSON.stringify([actor,request.mutationId,request.snapshotVersion,selected.id,selected.expectedUpdatedAt,selected.quantity])).digest('hex');
   if(selected.quantity>1){const receipt=(await readReceipt(()=>inventoryDdb.send(new GetCommand({TableName:inventoryTable('InventoryHistory'),Key:{id:categoryReceiptId},ConsistentRead:true})))).Item;if(receipt){if(JSON.parse(receipt.newValue).fingerprint!==categoryFingerprint)throw Error('別の内容で使用された受付です。再読み込みしてください。');await recordResult({id:selected.id,status:'saved',message:'同じ受付のカテゴリー追加を確認しました。複数在庫の全数量選択では通常販売を継続しています。'});continue;}}
   const finishIdentity={inventoryId:selected.id,inventoryVersion:selected.expectedUpdatedAt,mutationId:request.mutationId,snapshotVersion:request.snapshotVersion,quantity:selected.quantity,actor};
   const finishPrior=await readReceipt(()=>readWholesaleFinish(finishIdentity));
   if(finishPrior?.state==='PENDING'){const latest=await readReceipt(()=>getInventoryRaw(selected.id));if(!latest||latest.updatedAt!==selected.expectedUpdatedAt){await recordResult({id:selected.id,status:'failed',message:'元の受付後に在庫が更新されたため、以前の販売停止は再開しません。最新情報で現在の結果を確認してください。'});continue;}}
   if(finishPrior&&(finishPrior.state!=='REJECTED'||finishPrior.fingerprint===wholesaleFinishFingerprint(finishIdentity))){const updatedAt=await finishWholesaleStock(finishIdentity,[],ctx.wholesaleId,ctx.normalSaleIds,authorize);clearInventoryCountCache();await recordResult({id:selected.id,status:'saved',updatedAt,message:'同じ受付の販売停止・業者間確定結果を確認しました。'});continue;}
   const current=await getInventoryRaw(selected.id);
   if(!current)throw Error('商品が見つかりません。');
   // Reconcile unknown previous outcomes before considering any second write.
   if(inventoryCategoryIds(current).includes(ctx.wholesaleId)){if(current.updatedAt!==selected.expectedUpdatedAt)throw Error('別の操作で商品が更新されています。再読み込みしてください。');if(selected.quantity===Number(current.quantity)){await recordResult({id:selected.id,status:'already'});continue;}}
   if((parseCustomFields(current.customFields)?.__belloWholesaleSplit as {state?:string}|undefined)?.state==='EC_QUANTITY_PENDING')throw Error('前回のEC数量反映が未完了です。結果を確認してください。');
   if(ctx.flows.some(f=>f.inventoryId===selected.id&&(f.save.state==='PENDING'||f.save.state==='VERIFY_REQUIRED'||Object.values(f.channels).some(c=>['PENDING','VERIFY_REQUIRED'].includes(c.state)))))throw Error('前回のEC処理の結果を先に確認してください。');
   const binding=ctx.bindings.get(selected.id);
   if(!binding||!wholesaleRow(current,binding.imageUrl,ctx.wholesaleId))throw Error('出品状態または在庫が変わりました。再読み込みしてください。');
   if(ctx.manual.snapshot?.version!==request.snapshotVersion||current.updatedAt!==selected.expectedUpdatedAt)throw Error('情報が更新されています。再読み込みしてください。');
   const checks:InventoryTransaction=[{ConditionCheck:{TableName:ECONVENI_WORKFLOW_TABLE,Key:{pk:'ECONVENI#OBSERVED_CATALOG'},ConditionExpression:'#v=:v',ExpressionAttributeNames:{'#v':'version'},ExpressionAttributeValues:{':v':request.snapshotVersion}}}];
   for(const productId of binding.productIds){
    const link=ctx.manual.links.find(l=>!l.disabled&&l.inventoryId===selected.id&&l.productId===productId);
    const flow=ctx.flows.find(f=>f.inventoryId===selected.id&&f.save.productId===productId);
    if(link)checks.push({ConditionCheck:{TableName:ECONVENI_WORKFLOW_TABLE,Key:{pk:manualLinkKey(link)},ConditionExpression:'revision=:r AND productId=:p AND (attribute_not_exists(disabled) OR disabled=:no)',ExpressionAttributeValues:{':r':link.revision,':p':productId,':no':false}}});
    if(flow&&!checks.some(c=>c.ConditionCheck?.Key?.pk===flow.pk))checks.push({ConditionCheck:{TableName:ECONVENI_WORKFLOW_TABLE,Key:{pk:flow.pk},ConditionExpression:'revision=:r',ExpressionAttributeValues:{':r':flow.revision}}});
   }
   if(!Number.isSafeInteger(current.quantity)||selected.quantity>Number(current.quantity))throw Error('業者間数量は現在の在庫数以内で入力してください。');
   const existingCategories=inventoryCategoryIds(current);
   if(current.categoryId&&existingCategories[0]!==current.categoryId)throw Error('主カテゴリーとカテゴリー一覧が一致しません。商品詳細で確認してください。');
   if(selected.quantity<Number(current.quantity)){
    const products=(ctx.manual.snapshot?.products??[]).filter(p=>binding.productIds.includes(p.productId));
    const mercariProofs=await preflightWholesaleMercari(selected.id,products.filter(p=>p.channels.MERCARI_SHOPS.state==='ACTIVE').map(p=>{if(!p.channels.MERCARI_SHOPS.listingId)throw Error('メルカリShopsの出品番号を確認してください。');return p.channels.MERCARI_SHOPS.listingId;}),Number(current.quantity));
    const result=await split(splitRequest,actor,{...splitOptions,extraWrites:checks,transactionWrites:(result,source)=>[...wholesaleQuantityWrites({result,source,actor,mutationId:splitMutation,bindingChecks:checks,mercariProofs,products:(ctx.manual.snapshot?.products??[]).filter(p=>binding.productIds.includes(p.productId))}),wholesaleResultWrite(ECONVENI_WORKFLOW_TABLE,{actor,mutationId:request.mutationId,receiptKey:'STOCK_SPLIT:'+splitMutation,inventoryId:result.splitId,name:source.name,displayId:result.splitId,quantity:result.splitQuantity,at:result.updatedAt,source:'split'})],validateSource:source=>{if(!wholesaleRow(source,binding.imageUrl,ctx.wholesaleId)||source.categoryId&&inventoryCategoryIds(source)[0]!==source.categoryId)throw Error('商品が更新されています。再読み込みしてください。');}});
    clearInventoryCountCache();await recordResult({id:selected.id,status:'saved',...result,message:'在庫ページを分割しました。EC側の数量は未反映です。eコンビニで販売用の残数を確認してください。'});continue;
   }
   if(current.quantity===1){
    const targets=(ctx.manual.snapshot?.products??[]).filter(p=>binding.productIds.includes(p.productId)).flatMap(p=>{const link=ctx.manual.links.find(l=>!l.disabled&&l.inventoryId===selected.id&&l.productId===p.productId),flow=ctx.flows.find(f=>f.inventoryId===selected.id&&f.save.productId===p.productId);return (['BASE','MERCARI_SHOPS','YAHOO'] as const).flatMap(channel=>p.channels[channel].state==='ACTIVE'?[{channel,productId:p.productId,listingId:p.channels[channel].listingId??'',...(link?{linkKey:manualLinkKey(link),linkRevision:link.revision}:{}),...(flow?.save.fingerprint?{workflowFingerprint:flow.save.fingerprint}:{})}]:[]);});
    const updatedAt=await finishWholesaleStock(finishIdentity,targets,ctx.wholesaleId,ctx.normalSaleIds,authorize);
    clearInventoryCountCache();await recordResult({id:selected.id,status:'saved',updatedAt,message:'販売先の停止・削除を確認し、業者間専用にしました。'});continue;
   }
   // Multi-stock full selection retains the existing selling categories until
   // the user separately confirms its stop policy. Every actual edit advances
   // the ordered list timestamp; database updatedAt alone is not the GSI key.
   const changedAt=new Date().toISOString();
   await persistInventoryWithCategories({id:selected.id,categoryIds:[...existingCategories,ctx.wholesaleId],listUpdatedAt:changedAt,updatedBy:actor},selected.expectedUpdatedAt,
    {current,history:{source:'業販カテゴリー追加',actor,operationId:request.mutationId},extraWrites:[...checks,wholesaleResultWrite(ECONVENI_WORKFLOW_TABLE,{actor,mutationId:request.mutationId,receiptKey:categoryReceiptId,inventoryId:selected.id,name:current.name,displayId:current.displayId,quantity:selected.quantity,at:changedAt,source:'category'}),{Put:{TableName:inventoryTable('InventoryHistory'),Item:{id:categoryReceiptId,inventoryId:selected.id,fieldName:'業販カテゴリー追加',newValue:JSON.stringify({fingerprint:categoryFingerprint,name:current.name,displayId:current.displayId,quantity:selected.quantity,mutationId:request.mutationId}),changedBy:actor,changedAt,createdAt:changedAt,updatedAt:changedAt,__typename:'InventoryHistory'},ConditionExpression:'attribute_not_exists(id)'}}]});
   clearInventoryCountCache();await recordResult({id:selected.id,status:'saved',message:'業者間カテゴリーを追加しました。複数在庫の全数量選択では通常販売を継続しています。'});
  }catch(error){await recordResult({id:selected.id,status:error instanceof WholesaleFinishUnconfirmed||(error instanceof InventorySaveError||error instanceof StockSplitError)&&error.code==='UNCONFIRMED'?'unknown':'failed',message:error instanceof Error?error.message:'保存結果を確認してください。'});}
 }
 return {results};
}
