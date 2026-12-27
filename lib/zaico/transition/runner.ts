import {unpaidSaleMatch} from './unpaidSaleMatch';
import {assertNoAmbiguousSaleSplit,saleLikeCategoryNames,SaleSplitHoldError} from './saleSplitGuard';
import {findCreateIdentityCollision} from './createIdentityGuard';
import {randomUUID} from 'node:crypto';
import {applyFields,localFields,normalizeSharedFields,outgoingPatch,remoteFields,type Masters,type Row} from './mapping';
import {changedFields,equal,reconcileFields,type SharedFields} from './protocol';
import {ITEM_PREFIX,type Control} from './store';
import type {V2Inventory} from './v2Client';
import {sourceDatePatch} from './sourceDates';
import {needsPhoto,procurementPhoto} from './images';
import {splitCategoryNames} from '../../inventory/categories';

export interface SyncWindow {remote:V2Inventory[];end:string;start?:string;full:boolean;initial:boolean}
export interface TransitionPort{
  getControl():Promise<Control>;
  saveControl(next:Control):Promise<Control>;
  states():Promise<Row[]>;
  saveState(next:Row):Promise<Row>;
  inventories():Promise<Row[]>;
  inventory(id:string):Promise<Row|undefined>;
  masters():Promise<Masters>;
  archive(label:string,value:unknown):Promise<string>;
  readArchive(key:string):Promise<SyncWindow>;
  saveInventory(row:Row,expected?:string):Promise<Row>;
  saveSourceDates(row:Row,remote:V2Inventory,includeUpdated:boolean):Promise<Row>;
  deleteInventory(row:Row):Promise<void>;
  generateSku():Promise<string>;
  syncImage(row:Row,remote:V2Inventory,ownUploadedUrl?:string):Promise<Row>;
  readPrimaryImage?(row:Row):Promise<string>;
  history(row:Row,changes:SharedFields):Promise<void>;
  api:{
    list(input:{start?:string;end:string;page:number;includeDeleted?:boolean}):Promise<{data:V2Inventory[];pagination:{current_page:number;total_pages:number;total_count:number}}>;
    get(id:string):Promise<V2Inventory|null>;
    patch(id:string,body:Record<string,unknown>):Promise<{data?:V2Inventory}|null>;
    create(body:Record<string,unknown>):Promise<{data?:V2Inventory}|null>;
    remove(id:string):Promise<unknown>;
  };
  now():number;
  deadline:number;
}
const active=(row:Row|undefined)=>row&&!row.deletedAt&&row.listingPartition!=='MERGED';
const done=(p:TransitionPort)=>p.now()>=p.deadline-25_000;
function message(e:unknown){return e instanceof Error?e.message:'同期に失敗しました。';}
function observedRemoteDate(...states:(Row|undefined)[]){
  const dates=states.flatMap(state=>[state?.remoteUpdatedAt,state?.remote?.updated_at])
    .filter((date):date is string=>typeof date==='string'&&Number.isFinite(Date.parse(date)));
  return dates.sort((a,b)=>Date.parse(b)-Date.parse(a))[0];
}
function olderRemote(remote:V2Inventory,state:Row|undefined){
  const incoming=Date.parse(remote.updated_at??''),observed=Date.parse(observedRemoteDate(state)??'');
  // Do not invent an ordering for absent/invalid/equal source timestamps.
  return Number.isFinite(incoming)&&Number.isFinite(observed)&&incoming<observed;
}
function assignedCreateCode(state:Row|undefined,local:Row|undefined,remote:SharedFields){
  const assigned=state?.remoteBase?.barcode;
  return active(local)&&state?.desired&&Object.prototype.hasOwnProperty.call(state.desired,'barcode')&&
    !state.desired.barcode&&!state.localBase?.barcode&&!local!.barcode&&
    typeof assigned==='string'&&/^tw\d{1,100}$/.test(assigned)&&assigned===remote.barcode?assigned:undefined;
}

/**
 * One durable server lease surrounds this runner. Local comparisons use AWS
 * only; ZAICO requests happen solely for remote deltas or actual local edits.
 * Durable item states also detect deleted inventory pages without tombstone
 * retention in the inventory table.
 */
export async function runTransition(p:TransitionPort){
  let control=await p.getControl();
  if(control.phase==='STOPPED'||control.phase==='DISABLED')return;
  if((control.nextRunAt??0)>p.now()&&!control.work)return;
  const masters=await p.masters();
  const rows=await p.inventories();
  const states=await p.states();
  // This field did not exist in older checkpoints. Its initial value was blank,
  // not a concurrent ZAICO deletion. Upgrade in memory without bulk API writes.
  for(const state of states){
    for(const key of ['localBase','remoteBase','desired','rejectedDesired'] as const){
      if(state[key])state[key]=normalizeSharedFields({'custom.outboundName':null,...state[key]});
    }
  }
  const byId=new Map(rows.map(row=>[row.id,row]));
  const bySource=new Map<string,Row>();
  for(const row of rows){
    if(!active(row)||!row.sourceInventoryId)continue;
    if(bySource.has(row.sourceInventoryId))throw Error('同一ZAICO在庫IDの重複があるため同期を停止しました。');
    bySource.set(String(row.sourceInventoryId),row);
  }
  const stateById=new Map(states.map(s=>[s.inventoryId,s]));
  let refreshedSaleSnapshot=false;
  const save=async(s:Row)=>{
    // An undated response must not discard a previously established ordering.
    const remoteUpdatedAt=observedRemoteDate(s,stateById.get(s.inventoryId));
    const result=await p.saveState(remoteUpdatedAt?{...s,remoteUpdatedAt}:s);
    stateById.set(s.inventoryId,result);return result;
  };
  const markSaleHolds=async(inventoryIds:string[],sourceId:string)=>{
    // Write reverse evidence BEFORE the orphan error. A timeout may leave a
    // conservative hold, but must never leave office's bounded reads unaware.
    for(const inventoryId of inventoryIds){
      const state=stateById.get(inventoryId);
      const saleSplitHolds=[...new Set([...(state?.saleSplitHolds??[]),sourceId])].sort();
      if(!equal(state?.saleSplitHolds,saleSplitHolds))await save({...state,id:ITEM_PREFIX+inventoryId,inventoryId,
        ...(!state?{status:'SALE_SPLIT_HOLD'}:{}),saleSplitHolds});
    }
  };
  const clearResolvedSaleHolds=async()=>{
    const resolved=new Set([...stateById.values()].filter(state=>state.sourceId&&['OK','DELETED'].includes(state.status)).map(state=>String(state.sourceId)));
    for(const state of stateById.values())if(state.status==='ERROR'&&state.saleSplitHoldInventoryIds?.length)resolved.delete(String(state.sourceId));
    for(const state of stateById.values())if(Array.isArray(state.saleSplitHolds)&&state.saleSplitHolds.some((id:string)=>resolved.has(id))){
      const saleSplitHolds=state.saleSplitHolds.filter((id:string)=>!resolved.has(id));
      await save({...state,saleSplitHolds,...(!saleSplitHolds.length&&state.status==='SALE_SPLIT_HOLD'?{status:'PENDING'}:{})});
    }
  };
  const statusSummary=()=>({
    rawCount:[...stateById.values()].filter(s=>s.status!=='DELETED'&&s.rawValues&&Object.keys(s.rawValues).length).length,
    issueIds:[...stateById.values()].filter(s=>(!['OK','DELETED'].includes(s.status))||(s.conflict&&!s.conflictAcknowledgedAt))
      .slice(0,100).map(s=>s.inventoryId),
  });

  async function fillPhoto(local:Row,state:Row,remote:V2Inventory){
    const photo=procurementPhoto(local);
    if(!photo||!p.readPrimaryImage||remote.item_image?.url||state.imageExport?.fingerprint===photo.fingerprint)return;
    // Read the current inventory again so deletion/replacement during a sync
    // cannot cause an old image to be uploaded.
    const latest=await p.inventory(local.id);
    if(!active(latest)||procurementPhoto(latest)?.fingerprint!==photo.fingerprint||latest?.outboundBatchId)return;
    const encoded=await p.readPrimaryImage(latest!);
    await p.archive('before-photo-export',{inventoryId:local.id,remote,fingerprint:photo.fingerprint});
    state=await save({...state,imageAttempt:{fingerprint:photo.fingerprint,at:new Date(p.now()).toISOString()},status:'IMAGE_UNCONFIRMED'});
    await p.api.patch(state.sourceId,{item_image:encoded});
    const verified=await p.api.get(state.sourceId);
    if(!verified||verified.deleted||!verified.item_image?.url)throw Error('ZAICOへの写真保存を確認できません。次回同期で再確認します。');
    if(olderRemote(verified,{...state,remote}))throw Error('ZAICOの写真確認が古いため次回再確認します。');
    await save({...state,remote:verified,imageExport:{fingerprint:photo.fingerprint,url:verified.item_image.url},imageAttempt:null,status:'OK',error:null});
  }

  async function acceptRemote(remote:V2Inventory,initial:boolean){
    const sourceId=String(remote.id);
    const linked=bySource.get(sourceId);
    let state=linked?stateById.get(linked.id):[...stateById.values()].find(s=>s.sourceId===sourceId);
    // Windows are immutable and may be replayed after a newer authoritative
    // GET was checkpointed. Reject older snapshots before deletes or imports.
    if(olderRemote(remote,state))return;
    // A previous successful checkpoint must not erase a user edit on replay.
    if(initial&&state?.initialRunId===control.initialRunId&&state.status==='OK')return;
    let local=linked?await p.inventory(linked.id):state?await p.inventory(state.inventoryId):undefined;
    if(remote.deleted){
      if(local){
        if(!initial&&state&&Object.keys(changedFields(state.localBase,localFields(local))).length){
          const backup=await p.archive('conflict-deleted',local);
          state={...state,conflict:{at:new Date(p.now()).toISOString(),reason:'ZAICO側で削除。BELLOの未反映編集をバックアップしました。',backup}};
        }
        await p.archive('before-delete',{local,remote});
        await p.deleteInventory(local);
        await save({...state,id:ITEM_PREFIX+local.id,inventoryId:local.id,sourceId,status:'DELETED',remote,deletedConfirmed:true,error:null,initialRunId:control.initialRunId});
      }else if(state&&state.status!=='DELETED'){
        // A successful DELETE may lose its reply or its state write. A later
        // confirmed tombstone/404 completes the journal without deleting twice.
        await save({...state,status:'DELETED',remote,deletedConfirmed:true,error:null});
      }
      return;
    }
    const proposed=await remoteFields(remote,masters);
    let adoptedSale=false;
    if(!active(local)){
      // resolve() may create a master without mutating the run's category
      // array. Classify the incoming labels, not the potentially older cache.
      const saleLike=saleLikeCategoryNames(splitCategoryNames(remote.category??''));
      // The run's initial inventory scan may predate the frozen remote-window
      // fetch by minutes. Refresh once, only when a new sale-like item appears.
      // A still-active parent also fences import-before-sale, without waiting
      // for the automated split's child to exist.
      if(saleLike&&!refreshedSaleSnapshot){
        const latest=await p.inventories(),latestSources=new Map<string,Row>();
        for(const row of latest)if(active(row)&&row.sourceInventoryId){
          const id=String(row.sourceInventoryId);
          if(latestSources.has(id))throw Error('同一ZAICO在庫IDの重複があるため同期を停止しました。');
          latestSources.set(id,row);
        }
        byId.clear();bySource.clear();
        for(const row of latest)byId.set(row.id,row);
        for(const [id,row] of latestSources)bySource.set(id,row);
        refreshedSaleSnapshot=true;
        const newlyLinked=bySource.get(sourceId);
        if(newlyLinked){local=await p.inventory(newlyLinked.id);state=stateById.get(newlyLinked.id)??state;}
      }
      if(!active(local)){
        const matched=unpaidSaleMatch([...byId.values()],proposed.fields,sourceId);
        if(!matched&&state?.status==='ERROR'&&String(state.error).includes('同じオークションの入金待ち売却在庫'))throw Error(state.error);
        if(matched){
          local=await p.inventory(matched.id);
          if(!local||unpaidSaleMatch([local],proposed.fields,sourceId)?.id!==matched.id)throw Error('同じオークションの入金待ち売却在庫があります。数量・カテゴリ・出品IDの対応を確認するまでZAICO同期を保留します。');
          state=stateById.get(matched.id)??state;adoptedSale=true;
        }
        if(!matched)assertNoAmbiguousSaleSplit([...byId.values()],proposed.fields,sourceId,saleLike);
      }
    }
    // Recover older creates where ZAICO's generated code was misclassified as
    // a rejected field. Only accept the exact code observed at creation, while
    // the original request and the current local code are both still blank.
    const assigned=assignedCreateCode(state,local,proposed.fields);
    if(!initial&&assigned&&state){
      // A barcode is a real editable field: advance the edit version so a
      // form opened before assignment cannot silently overwrite the new code.
      local=await p.saveInventory({id:local!.id,barcode:assigned,updatedBy:'ZAICO暫定同期'},local!.updatedAt);
      state={...state,localBase:{...state.localBase,barcode:assigned}};
    }
    // A frozen list is not evidence that a rejected write was accepted. The
    // outbound pass verifies the original request against a fresh item GET.
    if(state?.status==='WRITE_REJECTED'&&local&&equal(localFields(local),state.rejectedDesired))return;
    if(!active(local)&&state&&!initial){
      // A local deletion is a pending outbound operation, not a request to
      // recreate the page from every incoming delta. Reconcile in local pass.
      return;
    }
    if(local?.outboundBatchId)throw Error('出庫処理中のため同期を次回に延期します。');
    // Linking a separately created source must not erase the recorded sale or its photo copies.
    let changes=adoptedSale?{}:proposed.fields,conflicts:unknown[]=[];
    if(!adoptedSale&&!initial&&local&&state?.localBase){
      const decision=reconcileFields(state.localBase,localFields(local),proposed.fields,state.remoteBase);
      changes=decision.toBello;conflicts=decision.conflicts;
    }
    if(!local){
      if([...stateById.values()].some(s=>s.status==='CREATE_UNCONFIRMED'&&!s.sourceId)){
        throw Error('ZAICO新規作成の結果が未確認です。重複を避けるため新しい商品の取込を保留しています。');
      }
      const id=randomUUID();
      local={id,sku:await p.generateSku(),sourceSystem:'ZAICO',sourceInventoryId:sourceId,listingPartition:'ACTIVE',images:[],createdBy:'ZAICO暫定同期'};
    }
    const before=localFields(local);
    const update=applyFields(local,changes,adoptedSale?undefined:proposed.raw);
    if(local.sourceSystem!=='ZAICO'||String(local.sourceInventoryId)!==sourceId){
      update.sourceSystem='ZAICO';update.sourceInventoryId=sourceId;
    }
    // Image processing is only required when ZAICO's main image actually changed.
    // A lost PUT reply is recovered from the next authoritative read, before
    // the photo can be downloaded back as a second BELLO image.
    if(state?.imageAttempt&&remote.item_image?.url){
      state={...state,imageExport:{fingerprint:state.imageAttempt.fingerprint,url:remote.item_image.url},imageAttempt:null};
    }
    const withImages=adoptedSale?local:await p.syncImage(local,remote,state?.imageExport?.url);
    if(!equal(local.images,withImages.images))update.images=withImages.images;
    const hasChange=!local.updatedAt||Object.keys(changedFields(before,{...before,...changes})).length||
      update.customFields!==local.customFields||update.images!==undefined||update.sourceInventoryId!==undefined;
    if(hasChange||conflicts.length)await p.archive(initial?'initial-before':'before-sync',{local,remote,conflicts});
    const matchesRemote=equal({...before,...changes},proposed.fields);
    const dates=sourceDatePatch(local,remote,matchesRemote);
    const datedSource=[remote.update_date,remote.updated_at].some(value=>typeof value==='string'&&Number.isFinite(Date.parse(value)));
    const listUpdatedAt=dates.listUpdatedAt??(datedSource?local.listUpdatedAt:undefined);
    let saved=hasChange?await p.saveInventory({...(!local.updatedAt?local:{}),...update,
      ...(listUpdatedAt?{listUpdatedAt}:{})},local.updatedAt):local;
    saved=await p.saveSourceDates(saved,remote,matchesRemote);
    if(hasChange)await p.history(saved,changedFields(before,localFields(saved)));
    byId.set(saved.id,saved);bySource.set(sourceId,saved);
    // Local-only changes stay different from the shared baseline until sent.
    // Keep preserved sale values as pending BELLO differences against the observed remote.
    const baseline=adoptedSale?proposed.fields:initial||!state?localFields(saved):{...state.localBase,...changes};
    for(const [key,value] of Object.entries(localFields(saved)))if(equal(value,proposed.fields[key]))baseline[key]=value;
    if(state&&state.inventoryId!==saved.id){
      await save({...state,status:'DELETED',resolvedTo:saved.id,error:null});
      state=undefined;
    }
    const nextState={...state,id:ITEM_PREFIX+saved.id,inventoryId:saved.id,sourceId,remote,
      remoteBase:proposed.fields,localBase:baseline,status:'OK',error:null,
      rawValues:proposed.raw,initialRunId:control.initialRunId,
      ...(conflicts.length?{conflict:{at:new Date(p.now()).toISOString(),fields:conflicts},conflictAcknowledgedAt:null}:{})};
    if(!equal(state,nextState))await save(nextState);
  }

  // Freeze the remote window in S3 so a Lambda timeout resumes exactly the same
  // list rather than skipping records when updated_at/page contents move.
  if(!control.work){
    const initial=control.phase==='BASELINING';
    const full=initial||control.phase==='FINALIZING'||!!control.fullReconciliationRequestedAt||!control.lastFullReconciliationAt||
      p.now()-Date.parse(control.lastFullReconciliationAt)>=86_400_000;
    const end=new Date(p.now()-(control.stopRequestedAt?0:5_000)).toISOString();
    const start=!full&&control.lastSuccessfulPullAt?new Date(Date.parse(control.lastSuccessfulPullAt)-60_000).toISOString():undefined;
    const remote:V2Inventory[]=[];const seen=new Set<string>();let expectedCount:number|undefined;
    for(let page=1;;page++){
      if(done(p))throw Error('差分一覧の取得時間が上限を超えました。次回に再試行します。');
      const result=await p.api.list({start,end,page,includeDeleted:true});
      if(result.pagination.current_page!==page||
        (expectedCount!==undefined&&expectedCount!==result.pagination.total_count))throw Error('ZAICO一覧が取得中に変わりました。基準日時を進めず再取得します。');
      expectedCount=result.pagination.total_count;
      for(const item of result.data){if(seen.has(String(item.id)))throw Error('ZAICO一覧のページ重複を検出。基準日時は進めません。');seen.add(String(item.id));remote.push(item);}
      if(page>=result.pagination.total_pages)break;
    }
    if(remote.length!==expectedCount)throw Error('ZAICO一覧の件数が一致しません。基準日時は進めません。');
    const backup=initial&&!control.backupKey?await p.archive('initial-full-bello',{rows,masters:{categories:masters.categories,locations:masters.locations,statuses:masters.statuses}}):control.backupKey;
    const key=await p.archive('remote-window',{remote,end,start,full,initial});
    control=await p.saveControl({...control,backupKey:backup,work:{key,index:0,end,full,initial,
      ...(full&&control.fullReconciliationRequestedAt?{fullRequestAt:control.fullReconciliationRequestedAt}:{})},lastError:null});
  }
  const window=await p.readArchive(control.work.key);
  if(!Array.isArray(window.remote)||window.end!==control.work.end||typeof window.initial!=='boolean')
    throw Error('保存された同期範囲を確認できません。');
  // Reuse observed company field labels (including full-width punctuation) for
  // new items. This needs no extra ZAICO request and avoids guessing aliases.
  masters.attributeNames=[...new Set([
    ...states.flatMap(s=>Object.keys(s.remote?.optional_attributes??{})),
    ...window.remote.flatMap(r=>Object.keys(r.optional_attributes??{})),
  ])];
  const remoteIds=new Set(window.remote.map((r:V2Inventory)=>String(r.id)));
  // FULL omissions without an explicit tombstone are never assumed to be deletes.
  for(let index=control.work.index;index<window.remote.length;index++){
    if(done(p))return;
    const remote=window.remote[index] as V2Inventory;
    try{await acceptRemote(remote,window.initial);}
    catch(e){
      const linked=bySource.get(String(remote.id));
      const id=linked?.id??`remote-${remote.id}`;
      const state=stateById.get(id);
      // Keep failed payload evidence without replacing the confirmed source
      // snapshot or advancing its ordering watermark from an unapplied item.
      const remoteErrorBackup=await p.archive('remote-error',{remote,error:message(e)});
      if(e instanceof SaleSplitHoldError)await markSaleHolds(e.inventoryIds,String(remote.id));
      await save({...state,id:ITEM_PREFIX+id,inventoryId:id,sourceId:String(remote.id),remoteErrorBackup,status:'ERROR',error:message(e),
        ...(e instanceof SaleSplitHoldError?{saleSplitHoldInventoryIds:e.inventoryIds}:{})});
    }
    // Item baselines make replay safe; avoid thousands of control writes.
    if((index+1)%25===0||index+1===window.remote.length)
      control=await p.saveControl({...control,work:{...control.work,index:index+1}});
  }
  if(window.full){
    const missing=new Map<string,Row>();
    for(const row of bySource.values())missing.set(String(row.sourceInventoryId),{sourceId:String(row.sourceInventoryId)});
    for(const state of stateById.values())if(state.sourceId)missing.set(state.sourceId,state);
    for(const state of [...missing.values()].sort((a,b)=>String(a.sourceId).localeCompare(String(b.sourceId)))){
      if(!state.sourceId||remoteIds.has(state.sourceId)||state.status==='DELETED')continue;
      if(control.work.missingAfter&&String(state.sourceId).localeCompare(control.work.missingAfter)<=0)continue;
      if(done(p))return;
      // Confirm absent records individually; never delete on a partial catalogue.
        const remote=await p.api.get(state.sourceId);
      if(remote)await acceptRemote(remote,window.initial);
      else await acceptRemote({id:Number(state.sourceId),deleted:true} as V2Inventory,window.initial);
      control=await p.saveControl({...control,work:{...control.work,missingAfter:String(state.sourceId)}});
    }
  }
  await clearResolvedSaleHolds();
  // An ambiguous sale split must fence new outbound creates, but must not
  // freeze unrelated linked products or the inbound polling watermark.
  const ambiguousSale=()=>[...stateById.values()].some(s=>s.sourceId&&s.status==='ERROR'&&String(s.error).includes('同じオークションの入金待ち売却在庫'));
  if(window.initial){
    const failures=[...stateById.values()].filter(s=>s.status==='ERROR');
    if(failures.length){
      control=await p.saveControl({...control,...statusSummary(),work:null,nextRunAt:p.now()+control.pollMinutes*60_000,lastError:`初回同期 ${failures.length} 件を再確認中。ZAICOへの送信は停止しています。`});
      return;
    }
    control=await p.saveControl({...control,...statusSummary(),phase:'ACTIVE',initialCompletedAt:new Date(p.now()).toISOString(),
      lastSuccessfulPullAt:window.end,lastFullReconciliationAt:window.end,work:null,nextRunAt:0,
      lastError:null,summary:{initialCount:window.remote.filter((r:V2Inventory)=>!r.deleted).length}});
    // Outbound starts on the next tick after the entire baseline completed.
    return;
  }

  // Process actual local changes, coalesced for at least 15 seconds. A no-op
  // save merely advances updatedAt and produces no ZAICO request.
  const candidates=[...new Set([...byId.keys(),...stateById.keys()])].sort();
  let pending=control.work.localPending??0;
  for(const id of candidates){
    if(control.work.localAfter&&id<=control.work.localAfter)continue;
    if(done(p))return;
    // Advance before continuing; failed/uncertain operations have durable item
    // journals and are retried on the next complete polling window.
    const checkpoint=async()=>{control=await p.saveControl({...control,work:{...control.work,localAfter:id,localPending:pending}});};
    let state=stateById.get(id);
    let local=byId.get(id);
    if(state?.status==='OK'&&active(local)&&state.localBase&&
      Object.keys(changedFields(state.localBase,localFields(local!))).length===0&&(!p.readPrimaryImage||!needsPhoto(local,state)))continue;
    local=await p.inventory(id);
    if(!state&&!active(local))continue;
    if(local?.outboundBatchId){pending++;continue;}
    if(state?.status==='DELETED')continue;
    if(state?.status==='CREATE_UNCONFIRMED'){pending++;continue;}
    if(local?.updatedAt&&local.updatedBy!=='ZAICO暫定同期'&&p.now()-Date.parse(local.updatedAt)<15_000){pending++;continue;}
    const alive=!!active(local);
    const desired=alive?localFields(local!):{};
    const changed=state?.localBase?changedFields(state.localBase,desired):desired;
    if(alive&&state&&Object.keys(changed).length===0&&state.status==='OK'&&(!p.readPrimaryImage||!needsPhoto(local,state)))continue;
    if(!alive&&state?.deletedConfirmed)continue;
    try{
      if(!state?.sourceId){
        if(!local)continue;
        if(state?.saleSplitHolds?.length||[...stateById.values()].some(s=>s.status==='ERROR'&&Array.isArray(s.saleSplitHoldInventoryIds)&&s.saleSplitHoldInventoryIds.includes(id))){pending++;await checkpoint();continue;}
        if(ambiguousSale()){pending++;await checkpoint();continue;}
        // An explicit local sale hold is scoped to that page. Other uniquely
        // unmatched purchases can proceed once orphan remote guards resolve.
        if(state?.status==='ERROR'&&String(state.error).includes('同じオークションの入金待ち売却在庫')){pending++;await checkpoint();continue;}
        const collision=findCreateIdentityCollision(id,desired,[...stateById.values()]
          .filter(s=>s.sourceId&&s.status!=='DELETED'&&s.remoteBase)
          .map(s=>({inventoryId:s.inventoryId,sourceId:s.sourceId,fields:s.remoteBase})));
        if(collision)throw Error(`連携済みの商品 ${collision.inventoryId} と出品IDが重なっています。新規作成せず、売却記録の対応を確認してください。`);
        if(local.sourceInventoryId)throw Error('初回同期で未確認の商品です。ZAICOから再取得してください。');
        // Mark BEFORE non-idempotent create. A timeout must never produce a second inventory.
        state=await save({...state,id:ITEM_PREFIX+id,inventoryId:id,status:'CREATE_UNCONFIRMED',desired,localBase:desired,remoteBase:desired,localVersion:local.updatedAt});
        const response=await p.api.create(outgoingPatch(desired,undefined,masters));
        const sourceId=String(response?.data?.id??'');
        if(!/^[1-9]\d*$/.test(sourceId))throw Error('ZAICO新規作成の結果を確認できません。自動再作成は停止しました。');
        state=await save({...state,sourceId,status:'VERIFYING'});
        const verified=await p.api.get(sourceId);
        if(!verified)throw Error('作成したZAICO商品を再取得できませんでした。');
        const actual=await remoteFields(verified,masters);
        // ZAICO generates a tw-code when a new product has no barcode. It is
        // an initial assigned value, not a rejected save or a later user edit.
        const generated=!desired.barcode&&typeof actual.fields.barcode==='string'&&/^tw\d{1,100}$/.test(actual.fields.barcode)?actual.fields.barcode:undefined;
        const accepted=generated?{...desired,barcode:generated}:desired;
        // Preserve concurrent edits; only fill a code which is still blank.
        const latest=await p.inventory(id);
        if(!latest)throw Error('ZAICO作成中にBELLO商品が削除されました。管理者の確認が必要です。');
        local=await p.saveInventory({id,sourceSystem:'ZAICO',sourceInventoryId:sourceId},latest.updatedAt);
        if(generated&&!latest.barcode)local=await p.saveInventory({id,barcode:generated,updatedBy:'ZAICO暫定同期'},local.updatedAt);
        local=await p.saveSourceDates(local,verified,equal(localFields(local),actual.fields));
        bySource.set(sourceId,local);
        const mismatches=changedFields(accepted,actual.fields);
        state=await save({...state,remote:verified,remoteBase:actual.fields,localBase:accepted,
          status:Object.keys(mismatches).length?'ERROR':'OK',error:Object.keys(mismatches).length?'ZAICOで保存されなかった項目があります。':null});
        if(state.status==='OK')await fillPhoto(local,state,verified);
        await checkpoint();
        continue;
      }
      // A real upstream read is mandatory immediately before every outbound write.
      const fresh=await p.api.get(state.sourceId);
      if(fresh&&olderRemote(fresh,state)){pending++;await checkpoint();continue;}
      if(!fresh||fresh.deleted){
        await acceptRemote({id:Number(state.sourceId),deleted:true} as V2Inventory,false);
        await checkpoint();
        continue;
      }
      if(state.imageAttempt&&fresh.item_image?.url){
        state=await save({...state,imageExport:{fingerprint:state.imageAttempt.fingerprint,url:fresh.item_image.url},imageAttempt:null});
      }
      if(!state.localBase||!state.remoteBase){
        await acceptRemote(fresh,true);
        continue;
      }
      const current=await remoteFields(fresh,masters);
      if(state.status==='WRITE_REJECTED'&&equal(desired,state.rejectedDesired)&&
        (!state.desired||!equal(state.desired,current.fields))){
        pending++;await checkpoint();continue;
      }
      if(!alive){
        // A historical/missing local page is not proof of an authorized
        // upstream deletion. Reconciliation defaults to a review-only hold.
        if(control.allowRemoteDeletes!==true){
          const archive=await p.archive('delete-review',{state,remote:fresh});
          await save({...state,status:'CONFLICT',error:'BELLOの商品が見つからないか履歴在庫です。ZAICOは削除せず、対応の確認を待っています。',conflict:{archive}});
          pending++;await checkpoint();continue;
        }
        if(!equal(state.remoteBase,current.fields)||!equal(state.remote?.item_image,fresh.item_image)||
          (state.remote?.updated_at&&fresh.updated_at&&state.remote.updated_at!==fresh.updated_at)){
          const archive=await p.archive('delete-conflict',{state,remote:fresh});
          await save({...state,status:'CONFLICT',error:'BELLO削除後にZAICOで変更されています。削除を停止しました。',conflict:{archive}});
          pending++;continue;
        }
        state=await save({...state,status:'DELETE_UNCONFIRMED'});
        await p.api.remove(state.sourceId);
        const remaining=await p.api.get(state.sourceId);
        if(remaining&&!remaining.deleted)throw Error('ZAICOの削除を確認できませんでした。');
        await save({...state,status:'DELETED',deletedConfirmed:true,error:null});
        await checkpoint();
        continue;
      }
      // Failed legacy creates may be outside the next delta window. Recover
      // their assigned code from this mandatory read before computing writes.
      if(assignedCreateCode(state,local,current.fields)){
        await acceptRemote(fresh,false);
        state=stateById.get(id)!;local=await p.inventory(id);
      }
      if(!local)continue;
      // The mandatory remote GET may take seconds. Re-read local fields before
      // deciding the sparse write so edits during that GET are not sent stale.
      local=await p.inventory(id);
      if(!active(local)||local?.outboundBatchId){pending++;await checkpoint();continue;}
      // Compare each side to its own last acknowledged fields. A verification
      // response can contain additional upstream edits not yet applied locally.
      let decision=reconcileFields(state.localBase,localFields(local!),current.fields,state.remoteBase);
      if(Object.keys(decision.toBello).length||decision.conflicts.length){
        await acceptRemote(fresh,false);
        state=stateById.get(id)!;local=await p.inventory(id);
      }
      if(!local)continue;
      // Applying remote fields can await image/storage work. Recompute from
      // the returned local revision before sending or recording a rejection.
      const attemptedLocal=localFields(local);
      decision=reconcileFields(state.localBase,attemptedLocal,current.fields,state.remoteBase);
      const toSend=decision.toZaico;
      if(Object.keys(toSend).length){
        await p.archive('before-outgoing',{local,remote:fresh,changes:toSend});
        state=await save({...state,status:'UPDATE_UNCONFIRMED',desired:{...current.fields,...toSend}});
        await p.api.patch(state.sourceId,outgoingPatch(toSend,fresh,masters));
        const verified=await p.api.get(state.sourceId);
        if(!verified)throw Error('更新後のZAICO商品を確認できませんでした。');
        if(olderRemote(verified,{...state,remote:fresh}))throw Error('更新後のZAICO確認が古いため次回再確認します。');
        const actual=await remoteFields(verified,masters);
        const refused=Object.keys(toSend).filter(key=>!equal(toSend[key],actual.fields[key]));
        if(refused.length){
          await save({...state,status:'WRITE_REJECTED',rejectedDesired:attemptedLocal});
          throw Error(`ZAICOで保存を確認できない項目: ${refused.join(', ')}`);
        }
        // Store only the version actually sent. A concurrent edit remains pending.
        const latest=await p.inventory(id);
        if(latest)await p.saveSourceDates(latest,verified,equal(localFields(latest),actual.fields));
        // Verification can observe additional ZAICO edits not yet applied to
        // BELLO. Keep their previous baseline until the inbound pass applies
        // them; otherwise those edits disappear from both change comparisons.
        state=await save({...state,remote:verified,remoteBase:{...current.fields,...toSend},localBase:{...state.localBase,...decision.toBello,...toSend},status:'OK',error:null,desired:null,rejectedDesired:null});
        await fillPhoto(local,state,verified);
      }else{
        const latest=await p.inventory(id);
        if(latest)await p.saveSourceDates(latest,fresh,equal(localFields(latest),current.fields));
        state=await save({...state,remote:fresh,remoteBase:current.fields,localBase:{...state.localBase,...decision.toBello},status:'OK',error:null,desired:null,rejectedDesired:null});
        await fillPhoto(local,state,fresh);
      }
    }catch(e){
      const latest=stateById.get(id)??state;
      await save({...latest,id:ITEM_PREFIX+id,inventoryId:id,status:['CREATE_UNCONFIRMED','WRITE_REJECTED'].includes(latest?.status)?latest!.status:'ERROR',error:message(e)});
      pending++;
    }
    await checkpoint();
  }
  const errors=[...stateById.values()].filter(s=>!['OK','DELETED'].includes(s.status));
  const conflicts=[...stateById.values()].filter(s=>s.conflict&&!s.conflictAcknowledgedAt);
  const completedFullRequest=!!control.fullReconciliationRequestedAt&&window.full&&control.work.fullRequestAt===control.fullReconciliationRequestedAt;
  const fullRequest=completedFullRequest?null:control.fullReconciliationRequestedAt;
  control=await p.saveControl({...control,...statusSummary(),work:null,lastSuccessfulPullAt:window.end,
    ...(window.full?{lastFullReconciliationAt:new Date(p.now()).toISOString()}:{}),
    ...(completedFullRequest?{fullReconciliationRequestedAt:null}:{}),
    nextRunAt:fullRequest?0:p.now()+control.pollMinutes*60_000,
    summary:{items:stateById.size,pending,errors:errors.length,conflicts:conflicts.length},
    lastError:ambiguousSale()?'入金待ち売却在庫とZAICOの対応を確認してください。新規送信を保留し、連携済み商品の同期を継続しています。':errors.length?`${errors.length} 件の未反映・要確認があります。`:null});
  // Finalization is deliberately two-stage. The administrator approves a
  // verified result; ordinary ticking never stops the integration by date.
  if(control.phase==='FINALIZING'){
    control=await p.saveControl({...control,finalCheck:{at:new Date(p.now()).toISOString(),windowEnd:window.end,
      pending,errors:errors.length,conflicts:conflicts.length,allRecordsCompared:window.full}});
    if(control.stopRequestedAt&&!pending&&!errors.length&&!conflicts.length){
      // The administrator requested stopping, but that request is fulfilled only
      // after fresh remote and local checks, not a ten-minute-old UI result.
      const tail=await p.api.list({start:window.end,end:new Date(p.now()).toISOString(),page:1,includeDeleted:true});
      const latest=await p.inventories();
      const aliveRows=latest.filter(active);
      const ids=new Set(aliveRows.map(row=>row.id));
      const clean=tail.data.length===0&&tail.pagination.total_count===0&&aliveRows.every(row=>{
        const state=stateById.get(row.id);
        return state?.status==='OK'&&state.localBase&&Object.keys(changedFields(state.localBase,localFields(row))).length===0&&(!p.readPrimaryImage||!needsPhoto(row,state));
      })&&[...stateById.values()].every(state=>state.status==='DELETED'||ids.has(state.inventoryId));
      if(clean)await p.saveControl({...control,phase:'STOPPED',stoppedAt:new Date(p.now()).toISOString(),stoppedBy:control.stopRequestedBy,lastSuccessfulPullAt:new Date(p.now()).toISOString()});
      else await p.saveControl({...control,nextRunAt:0,lastError:'最終確認中に変更を検出しました。もう一度同期してから連携を終了します。'});
    }
  }
}
