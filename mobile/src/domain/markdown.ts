import {planMarkdownRow,type MarkdownData as SharedData,type MarkdownJob,type MarkdownQueueRequest} from '../../../lib/listing/markdown';
export type MarkdownData=SharedData&{imageHeaders?:Record<string,string>;authenticatedImageOrigin?:string};
export interface MarkdownPorts{load(refreshCatalog?:boolean):Promise<MarkdownData>;queue(request:MarkdownQueueRequest):Promise<MarkdownJob>;jobs():Promise<MarkdownJob[]>;status(id:string):Promise<MarkdownJob|null>;newMutationId():string;readPublicPrice?:(id:string)=>Promise<import('../../../lib/listing/markdownPublicPrice').PublicMarkdownPrice>;}
export class MarkdownRejectedError extends Error{}
export const markdownMoney=(value:number|null)=>value===null?'未確認':`${value.toLocaleString('ja-JP')}円`;
export const channelName={YAHOO:'ヤフオク',BASE:'BASE',MERCARI_SHOPS:'メルカリShops'};
export const markdownStatus={queued:'受付済み',running:'処理中',succeeded:'成功',failed:'失敗',unknown:'結果不明',skipped:'対象外',complete:'処理終了',attention:'要確認'};
export class MarkdownController{
 state:{data:MarkdownData|null;selected:string[];prices:Record<string,string>;loading:boolean;busy:boolean;confirm:boolean;termsAccepted:boolean;error:string;jobs:MarkdownJob[];unknown:boolean}={data:null,selected:[],prices:{},loading:false,busy:false,confirm:false,termsAccepted:false,error:'',jobs:[],unknown:false};
 private listeners=new Set<(state:MarkdownController['state'])=>void>();private pending:MarkdownQueueRequest|null=null;
 constructor(private ports:MarkdownPorts){}
 subscribe(fn:(state:MarkdownController['state'])=>void){this.listeners.add(fn);return()=>{this.listeners.delete(fn);};}
 private change(change:Partial<MarkdownController['state']>){this.state={...this.state,...change};this.listeners.forEach(fn=>fn(this.state));}
 private attemptedCatalogRefresh=false;
 async load(refreshCatalog=false){if(this.state.loading||this.state.busy||this.state.unknown)return;this.change({loading:true,error:''});try{const data=await this.ports.load(refreshCatalog);this.change({data,selected:[],prices:{},confirm:false,termsAccepted:false});if(!refreshCatalog && data.canEdit && data.catalogStale && !this.attemptedCatalogRefresh){
   this.attemptedCatalogRefresh=true;
   this.change({data:await this.ports.load(true)});
  }
  await this.refreshJobs();}catch(error){this.change({error:error instanceof Error?error.message:'一覧を取得できませんでした。'});}finally{this.change({loading:false});}}
 toggle(id:string){if(this.locked||!this.state.data?.canEdit||!this.state.data.items.find(i=>i.id===id)?.eligible)return;const selected=this.state.selected.includes(id)?this.state.selected.filter(i=>i!==id):[...this.state.selected,id];if(selected.length>50){this.change({error:'一度に選択できるのは50件までです。'});return;}this.change({selected,confirm:false,termsAccepted:false,error:''});}
 selectAll(){if(this.locked||!this.state.data?.canEdit)return;this.change({selected:this.state.data.items.filter(i=>i.eligible).slice(0,50).map(i=>i.id),confirm:false,termsAccepted:false});}
 clear(){if(!this.locked)this.change({selected:[],confirm:false,termsAccepted:false});}
 setPrice(id:string,value:string){if(this.locked)return;this.change({prices:{...this.state.prices,[id]:value},confirm:false,termsAccepted:false,error:''});}
 get locked(){return this.state.loading||this.state.busy||this.state.unknown;}
 get plans(){return (this.state.data?.items??[]).filter(i=>this.state.selected.includes(i.id)).map(row=>({row,plan:planMarkdownRow(row,/^[0-9]+$/.test(this.state.prices[row.id]??'')?Number(this.state.prices[row.id]):NaN)}));}
 applyBulk(value:string,kind:'yen'|'percent'){if(this.locked)return;const amount=Number(value);if(!/^[0-9]+$/.test(value)||!Number.isSafeInteger(amount)||amount<=0||(kind==='percent'&&amount>=100)){this.change({error:'円引きは1円以上、率引きは1〜99%の整数で入力してください。'});return;}const prices={...this.state.prices};for(const {row} of this.plans){const old=row.channels.YAHOO.currentPrice;if(old!==null)prices[row.id]=String(kind==='yen'?old-amount:Math.floor(old*(100-amount)/100));}this.change({prices,confirm:false,termsAccepted:false,error:''});}
 review(){if(this.locked)return;const plans=this.plans;if(!plans.length||plans.some(p=>!p.plan.valid)){this.change({error:'選択商品の変更価格と変更できない理由を確認してください。'});return;}this.change({confirm:true,termsAccepted:false,error:''});}
 acceptTerms(value:boolean){if(!this.locked)this.change({termsAccepted:value});}
 back(){if(!this.locked)this.change({confirm:false,termsAccepted:false});}
 async submit(){if(this.state.busy||!this.state.data?.canEdit||!this.state.data.snapshotVersion||((!this.state.confirm||!this.state.termsAccepted)&&!this.pending))return;const plans=this.plans;if(!this.pending&&(!plans.length||plans.some(p=>!p.plan.valid)))return;const request=this.pending??{mutationId:this.ports.newMutationId(),termsAccepted:true as const,snapshotVersion:this.state.data.snapshotVersion,items:plans.map(({row})=>({id:row.id,expectedUpdatedAt:row.updatedAt,yahooPrice:Number(this.state.prices[row.id])}))};this.pending=request;this.change({busy:true,error:''});try{const job=await this.ports.queue(request);if(!job?.id)throw Error('未確認');this.pending=null;this.change({unknown:false,confirm:false,selected:[],prices:{},jobs:[job,...this.state.jobs.filter(j=>j.id!==job.id)]});}catch(error){if(error instanceof MarkdownRejectedError){this.pending=null;this.change({unknown:false,confirm:false,error:error.message});}else this.change({unknown:true,error:'受付結果が不明です。同じ操作の受付を再確認してください。新たな操作は行わず、処理履歴も確認してください。'});}finally{this.change({busy:false});}}
 async refreshJobs(){try{const jobs=await this.ports.jobs();this.change({jobs});}catch{this.change({error:'処理履歴を取得できません。価格変更の成功とは確認できていません。'});}}
 async refreshJob(id:string){try{const job=await this.ports.status(id);if(!job){this.change({error:'受付番号の処理を確認できません。成功とは確認できていません。'});return;}this.change({jobs:this.state.jobs.map(j=>j.id===id?job:j)});}catch{this.change({error:'結果を取得できません。前回の状態を表示しています。'});}}
}
