import {specialist,check,create,hash,step,type Task,type Agent,type Config} from './model'
import {changes,limit,put,type Op} from './store'
export type Decision={action:'consult'|'delegate'|'transfer'|'human'|'self'|'complete';target?:Agent;reason:string;request:string;expected:string;condition:string;minutes:number;wait:boolean}
export function decision(input:unknown,options:Agent[]):Decision{
 const b=input as Decision
 check(b&&['self','complete','consult','delegate','transfer','human'].includes(b.action))
 const external=['consult','delegate','transfer'].includes(b.action)
 check(!external||!!b.target&&options.includes(b.target))
 for(const v of [b.reason,b.request,b.expected,b.condition])check(typeof v==='string'&&v.length<=1500&&(!external||v.trim()))
 check(b.reason.trim()&&Number.isInteger(b.minutes)&&b.minutes>=1&&b.minutes<=10080&&typeof b.wait==='boolean')
 return {action:b.action,target:external?b.target:undefined,reason:b.reason,request:b.request,expected:b.expected,condition:b.condition,minutes:b.minutes,wait:b.wait}
}
export function assignChild(c:Config,t:Task,d:Decision,result:string){
 const target=d.target!
 check((!specialist(target)||!t.parentId)&&t.path.length<=(c.depth??3)&&!t.path.includes(target))
 const id=hash(JSON.stringify([t.root,target,d.request.trim(),d.expected.trim()]))
 const child=create({owner:t.actor,role:t.role},id,target,[d.request,'期待成果 '+d.expected,'完了条件 '+d.condition].join('\n'),t.inventoryId,t,c.depth??3)
 child.sourceEvent=t.sourceEvent??t.root
 child.deadline=Date.now()+d.minutes*60000
 child.kind=d.action
 child.responsible=d.action==='transfer'?t.agent:target
 child.readOnly=d.action==='consult'||t.readOnly
 const name=(id:Agent)=>c.agents.find(a=>a.id===id)?.name
 const progress=name(t.agent)+' → '+name(target)+' ｜ '+({consult:'相談中',delegate:'部分依頼',transfer:'移管受諾待ち'} as Record<string,string>)[d.action]+' ｜ '+d.reason
 child.progress=progress
 const parent=step(t,'waiting_dependency',progress,{privateOwner:specialist(target)?t.actor:t.privateOwner,responsible:t.agent,decision:d,childId:id,result,due:0,approved:undefined})
 const ops:Op[]=[...changes(parent,t),limit(t.root,c.count??10,'children'),put(id,{root:t.root,at:child.at,source:t.id,decision:d},undefined,'decisions')]
 return {child,ops}
}
export function resume(old:Task,child:Task){
 if(child.kind==='transfer'&&child.acceptedAt&&child.status==='completed'){
  return step(old,'completed','担当移管先が完了しました',{result:child.result,responsible:child.responsible??child.agent})
 }
 const returned=child.status==='completed'?child.result:child.progress
 return step(old,'queued','回答を受領。元担当が最新情報と完了条件を再確認中',{responsible:old.agent,reply:JSON.stringify({source:child.agent,condition:old.decision?.condition,status:child.status,answer:returned,previous:old.result}),result:undefined,tries:0,due:0})
}