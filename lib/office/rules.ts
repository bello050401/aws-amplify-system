import {check,type Config,type Task,type Agent} from './model';
import {get,put,list,guardConfig,type Op} from './store';
export type Edition={version:number;body:string;by:string;at:string};
export type Specialty={skills:string;operations:string;exclude:string;inputs:string;outputs:string;scope:string};
export const defaults:Partial<Record<Agent,string>>={dev:'障害原因の調査・コード修正・検証',analysis:'在庫・販売実績と価格の分析',listing:'商品情報の確認・出品原稿の作成'};
export function rules(c:Config,id:Agent){
 const a=c.agents.find(x=>x.id===id);check(a);
 const common=c.common;
 if(common)check(Number.isInteger(common.version)&&typeof common.body==='string','共通版を取得できないため保留中です');
 const individual=a.manual?.trim()||'';
 const manualSnapshot=common?'【共通 v'+common.version+'】\n'+common.body+'\n【個別 v'+(a.manualVersion??0)+'】\n'+individual:individual||undefined;
 return {manualSnapshot,commonVersion:common?.version??0,individualVersion:a.manualVersion??0};
}
export function currentRules(c:Config,t:Task){
 const s=rules(c,t.agent);
 return (s.manualSnapshot??'')===(t.manualSnapshot??'')&&s.commonVersion===(t.commonVersion??0)&&s.individualVersion===(t.individualVersion??0)
}
export const seed="・依頼の目的と完了条件を確認し、社内の最新データを根拠に判断してください。確認できない事実は未確認として扱ってください。\n・自分で完了できる業務は自分で進めてください。別の担当の専門知識や作業が必要なときは、目的、確認済みの事実、依頼内容、期待する結果を伝えてください。\n・依頼後は結果を確認し、元の目的を達成するまで追跡してください。担当移管は相手の受諾を確認してください。\n・同じ問題が繰り返される場合は原因と影響を整理し、仕組みの修正が必要なら開発担当に改善を依頼してください。並行して進められる通常業務は継続してください。\n・権限を超える操作や結果不明の更新は保留し、人が判断すべき点を明示してください。完了時は実施内容、確認結果、残っている課題を報告してください。";
export async function manualInfo(c:Config,admin:boolean){
 const draft=admin?await get<Edition>('draft','rules'):undefined;
 const history=await list<Edition>('editions',40);
 return {draft:admin?draft??{version:0,body:c.common?.body??seed}:undefined,history};
}
export async function updateRules(c:Config,by:string,b:Record<string,unknown>,ops:Op[]){
 const at=new Date().toISOString(),old=c.version;
 check(old===b.version,'設定が変更されました。再読み込みしてください。');
 if(b.action==='teamSettings'){
  const a=c.agents.find(x=>x.id===b.agent);check(a);
  const profile={} as Specialty;
  for(const k of ['skills','operations','exclude','inputs','outputs','scope'] as const){
   const value=b[k];check(typeof value==='string'&&value.length<=300);profile[k]=value.trim()
  }
  a.profile=profile;
  check(['off','observe','active'].includes(String(b.cooperation))&&typeof b.cooperation==='string');
  c.cooperation=b.cooperation as Config['cooperation'];
  const depth=Number(b.depth),count=Number(b.count);
  check(Number.isInteger(depth)&&depth>=1&&depth<=5&&Number.isInteger(count)&&count>=1&&count<=20);
  c.depth=depth;c.count=count
 }else{
  const draft=await get<Edition>('draft','rules');
  check((draft?.version??0)===b.draftVersion,'下書きが変更されました。保存前に再確認してください。');
  if(b.action==='draftRules'){
   check(typeof b.body==='string'&&b.body.length<=12000);
   ops.push(guardConfig(c),put('draft',{body:b.body,version:(draft?.version??0)+1,at,by},draft?.version,'rules'));return
  }
  check(draft&&b.body===draft.body&&b.confirm===true&&b.action==='publishRules','保存済みの変更内容を確認してください。');
  const version=(c.common?.version??0)+1;
  c.common={version,at,by,body:draft.body};
  ops.push(put(String(version).padStart(12,'0'),c.common,undefined,'editions'),put('draft',{...draft,version:draft.version+1},draft.version,'rules'))
 }
 c.version++;ops.push(put('config',c,old||undefined))
}