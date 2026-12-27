import type {OfficeData} from './model';

export function diagnostics(data:OfficeData,now:number){
 const day=(at:number)=>new Date(at+32400000).toISOString().slice(0,10);
 return data.agents.map(a=>{
  const tasks=data.tasks.filter(t=>t.agent===a.id);
  const today=tasks.filter(t=>day(Date.parse(t.at))===day(now));
  const count=(state:string)=>today.filter(t=>t.status===state).length;
  const last=tasks.filter(t=>t.status==='completed').map(t=>t.updatedAt).sort().at(-1);
  const pending=tasks.filter(t=>['queued','running','waiting_dependency'].includes(t.status));
  const delayed=pending.filter(t=>t.status==='queued'&&now-Date.parse(t.updatedAt)>=300000);
  const failed=tasks.filter(t=>t.status==='failed').length;
  const state=a.connection?.state;
  const issues=[data.paused?'停止中':'',state==='未設定'&&a.id==='listing'?'社内下書きのみ':state==='接続中'?'':state||'接続未確認',delayed.length?'受付から5分以上 '+delayed.length+'件':'',failed?'失敗履歴 '+failed+'件':''].filter(Boolean);
  return {name:a.name,id:a.id,status:issues.join(' · ')||'接続中',last,pending:pending.length,total:today.length,done:count('completed'),failed:count('failed'),waiting:count('waiting_input')+count('waiting_approval')};
 });
}
