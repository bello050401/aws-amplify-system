// Presentation state only. Eligibility, money and elapsed days come from BELLO.
import {sortWholesaleRows,type WholesaleRow,type WholesaleData as SharedWholesaleData,type WholesaleSaveRequest,type WholesaleSaveResult,type WholesaleSort} from '../../../lib/listing/wholesale';
import {restoreWholesaleData,wholesaleRecovery,wholesaleRecoveryStore,type WholesaleRecovery} from '../../../lib/listing/wholesaleRecovery';
export type {WholesaleRow};
export type WholesaleSortKey=WholesaleSort;
export type WholesaleData=SharedWholesaleData & {imageHeaders?:Record<string,string>;authenticatedImageOrigin?:string};
export interface WholesaleOutcome {id:string;success:boolean;message:string;unknown?:boolean;}
export interface WholesalePorts {
  load():Promise<WholesaleData>;
  save(request:WholesaleSaveRequest):Promise<WholesaleSaveResult>;
  newMutationId():string;
  recovery?:(owner:string)=>Promise<ReturnType<typeof wholesaleRecoveryStore>>;
  importSelection?:(recovery:WholesaleRecovery)=>Promise<unknown>;
}
export class WholesaleRejectedError extends Error {}
export const MAX_WHOLESALE_SELECTION=100;
export const sortWholesale=sortWholesaleRows;export function wholesaleAmount(value:number|null):string{return value===null?'未登録':`¥${value.toLocaleString('ja-JP')}`;}
export interface WholesaleState { data:WholesaleData|null; quantities:Record<string,number>; selected:string[]; loading:boolean; saving:boolean; error:string; notice:string; outcomes:WholesaleOutcome[]; previousSelection?:WholesaleRecovery; }
export function canSelectWholesaleRow(row:WholesaleRow){return !row.ecQuantityPending&&Number.isSafeInteger(row.quantity)&&row.quantity!>0&&(!row.alreadyWholesale||row.quantity!>1);}
export class WholesaleController {
  state:WholesaleState={data:null,quantities:{},selected:[],loading:false,saving:false,error:'',notice:'',outcomes:[]};
  private listeners=new Set<(state:WholesaleState)=>void>();
  private pending:WholesaleSaveRequest|null=null;
  private results:WholesaleSaveResult['results']=[];
  private durable=false;
  constructor(private ports:WholesalePorts){}
  subscribe(listener:(state:WholesaleState)=>void){this.listeners.add(listener);return()=>{this.listeners.delete(listener);};}
  private change(change:Partial<WholesaleState>){this.state={...this.state,...change};this.listeners.forEach(fn=>fn(this.state));}
  async load(){
    if(this.state.loading||this.state.saving)return;
    this.change({loading:true,error:''});
    try{const data=await this.ports.load();
      if(data.recoveryOwner&&!this.ports.recovery)throw Error('RECOVERY_STORAGE_REQUIRED');
      if(this.pending&&data.recoveryOwner!==this.state.data?.recoveryOwner)throw Error('RECOVERY_OWNER_CHANGED');
      const stored=data.recoveryOwner?await (await this.ports.recovery!(data.recoveryOwner)).read():null;
      if(stored)this.durable=true;
      const prior=stored??(this.pending?wholesaleRecovery(this.pending,this.state.data?.items??[],data.recoveryOwner??'',this.results):null);
      if(prior){this.pending=prior.request;this.results=prior.results??[];const succeeded=new Set(this.results.filter(r=>r.status==='saved'||r.status==='already').map(r=>r.id));this.change({data:restoreWholesaleData(data,prior),previousSelection:prior,selected:prior.request.items.filter(i=>!succeeded.has(i.id)).map(i=>i.id),quantities:Object.fromEntries(prior.request.items.map(i=>[i.id,i.quantity])),outcomes:this.results.map(r=>({id:r.id,success:r.status==='saved'||r.status==='already',unknown:r.status==='unknown',message:r.message??'同じ操作の結果を再確認してください。'})),notice:'前回の受付を保持しています。未確認の結果は同じ操作で再確認してください。'});}
      else{const allowed=new Set(data.items.filter(canSelectWholesaleRow).map(i=>i.id));this.change({data,selected:this.state.selected.filter(id=>allowed.has(id))});}
      if(prior&&this.ports.importSelection){try{await this.ports.importSelection(prior);}catch{this.change({notice:"前回の選択は端末に保持しています。サーバーへの記録は次回の読み込みで再確認します。"});}}
    }
    catch{this.change({error:'一覧を取得できませんでした。通信を確認して再読み込みしてください。'});}
    finally{this.change({loading:false});}
  }
  toggle(id:string){if(this.state.loading||this.state.saving||this.pending||!this.state.data?.canEdit)return;const item=this.state.data.items.find(i=>i.id===id);if(!item||!canSelectWholesaleRow(item))return;if(!this.state.selected.includes(id)&&this.state.selected.length>=MAX_WHOLESALE_SELECTION){this.change({error:"1回に選択できるのは100件までです。"});return;}this.change({selected:this.state.selected.includes(id)?this.state.selected.filter(x=>x!==id):[...this.state.selected,id]});}
  selectAll(){if(this.state.loading||this.state.saving||this.pending||!this.state.data?.canEdit)return;this.change({selected:this.state.data.items.filter(i=>!i.alreadyWholesale&&canSelectWholesaleRow(i)).slice(0,MAX_WHOLESALE_SELECTION).map(i=>i.id)});}
  clear(){if(this.state.loading||this.state.saving||this.pending)return;this.change({selected:[]});}
  quantity(id:string){const row=this.state.data?.items.find(i=>i.id===id);return this.state.quantities[id]??(row?.alreadyWholesale&&row.quantity!>1?1:row?.quantity??0);}
  setQuantity(id:string,quantity:number){if(this.state.loading||this.state.saving||this.pending)return;this.change({quantities:{...this.state.quantities,[id]:quantity}});}
  get validSelection(){return this.state.selected.every(id=>{const item=this.state.data?.items.find(i=>i.id===id),q=this.quantity(id);return !!item&&Number.isSafeInteger(q)&&q>=1&&q<=(item.alreadyWholesale?(item.quantity??0)-1:item.quantity??0);});}
  get unknown(){return !!this.pending;}
  get canLeave(){return !this.pending||this.durable;}
  async save(){
    if(this.state.saving||this.state.loading||!this.state.data?.canEdit||(!this.pending&&!this.state.data.snapshotVersion))return;
    const wasPending=!!this.pending;
    const request=this.pending??{items:this.state.data.items.filter(i=>this.state.selected.includes(i.id)&&canSelectWholesaleRow(i)).map(({id,updatedAt})=>({id,expectedUpdatedAt:updatedAt,quantity:this.quantity(id)})),snapshotVersion:this.state.data.snapshotVersion!,mutationId:this.ports.newMutationId()};
    if(!request.items.length)return;if(!this.pending&&!this.validSelection){this.change({error:'業者間数量は在庫数以内の1以上の整数にしてください。'});return;}if(request.items.length>MAX_WHOLESALE_SELECTION){this.change({error:"1回に選択できるのは100件までです。"});return;}
    if(!wasPending)this.durable=false;
    this.pending=request;this.change({saving:true,error:'',...(!wasPending?{notice:'',outcomes:[]}: {})});
    let sent=false;
    try{
      if(this.state.data.recoveryOwner){if(!this.ports.recovery)throw Error('RECOVERY_STORAGE_REQUIRED');await (await this.ports.recovery(this.state.data.recoveryOwner)).write(wholesaleRecovery(request,this.state.data.items,this.state.data.recoveryOwner,this.results));this.durable=true;}
      sent=true;
      const result=await this.ports.save(request);
      if(!Array.isArray(result?.results)||result.results.some(r=>!r||!['saved','already','failed','unknown'].includes(r.status)))throw Error('UNCONFIRMED_RESULT');
      // Confirmed immutable receipts stay confirmed if a later receipt read is
      // unavailable. A retry must never reselect an already completed item.
      result.results=result.results.map(r=>this.results.find(prior=>prior.id===r.id&&(prior.status==='saved'||prior.status==='already'))??r);
      const outcomes:WholesaleOutcome[]=result.results.map(r=>({id:r.id,success:r.status==='saved'||r.status==='already',unknown:r.status==='unknown',message:r.message??(r.splitId?`販売用${r.remainingQuantity}点・業者間用${request.items.find(i=>i.id===r.id)?.quantity}点に分けました。BELLO在庫内の分割が完了しました。販売先の出品状態・数量は変更していません。`:r.status==='saved'||r.status==='already'?'「業者間」を追加しました。':'追加できませんでした。')}));
      const ids=request.items.map(i=>i.id);
      if(outcomes.length!==ids.length||new Set(outcomes.map(i=>i.id)).size!==ids.length||outcomes.some(i=>!ids.includes(i.id)))throw Error('UNCONFIRMED_RESULT');
      const succeeded=new Set(outcomes.filter(i=>i.success).map(i=>i.id));
      const unresolved=outcomes.some(i=>i.unknown);
      if(unresolved&&this.state.data.recoveryOwner)await (await this.ports.recovery!(this.state.data.recoveryOwner)).write(wholesaleRecovery(request,this.state.data.items,this.state.data.recoveryOwner,result.results));
      if(!unresolved&&this.state.data.recoveryOwner)await (await this.ports.recovery!(this.state.data.recoveryOwner)).clear(request.mutationId);
      this.pending=unresolved?request:null;
      this.results=unresolved?result.results:[];
      this.change({data:{...this.state.data,items:this.state.data.items.map(i=>succeeded.has(i.id)?(()=>{const r=result.results.find(r=>r.id===i.id)!;return r.splitId?{...i,alreadyWholesale:false,ecQuantityPending:false,ecQuantityMessage:undefined,quantity:r.remainingQuantity??i.quantity,updatedAt:r.updatedAt??i.updatedAt}:{...i,alreadyWholesale:true};})():i)},selected:request.items.filter(i=>!succeeded.has(i.id)).map(i=>i.id),outcomes,notice:`${succeeded.size}件に「業者間」を追加しました。${unresolved?` 未確認 ${outcomes.filter(i=>i.unknown).length}件は同じ受付で再確認してください。`:''}`,error:outcomes.some(i=>!i.success)?unresolved?'未確認の商品があります。最新情報の再読み込みはできます。保存結果は同じ操作で再確認してください。':'追加できなかった商品があります。結果を確認し、最新情報を再読み込みしてください。':''});
    }catch(error){if(error instanceof WholesaleRejectedError&&!wasPending){
      try{if(this.state.data.recoveryOwner)await (await this.ports.recovery!(this.state.data.recoveryOwner)).clear(request.mutationId);this.pending=null;this.change({error:error.message});}
      catch{this.change({error:'受付記録を更新できません。同じ操作の結果を再確認してください。'});}
    }else this.change({error:sent?'保存結果を確認できません。同じ操作の結果を再確認してください。再確認が終わるまで選択は保持されます。':'受付内容を端末に保存できないため、送信していません。同じ操作の結果を再確認してください。'});}
    finally{this.change({saving:false});}
  }
}
