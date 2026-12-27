import {secretaryId} from '@/lib/office/secretary';
import {savePiece,documentFor} from '@/lib/office/documents';
import {manualInfo,updateRules,currentRules,rules} from '@/lib/office/rules';
import {enabled,person,present,manage,route,manualResult} from '@/lib/office/devices';
import {inventoryVerifiedReadSession} from '@/lib/inventory/mutationSession';
import {check,create,hash,specialist,step,transition,OfficeError,visible,type Agent,type User} from '@/lib/office/model';
import {letter,signature} from '@/lib/office/mail';
import {guardConfig,changes,config,get,limit,notify,put,snapshot,task,tx,type Op} from '@/lib/office/store';
export const dynamic='force-dynamic';
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
const login=async()=>await inventoryVerifiedReadSession() as User|null;
export async function GET(){
 const u=await login();if(!u)return reply({error:'再ログインしてください。'},401);if(u.role!=='ADMIN')return reply({error:'管理者専用です。'},403);
 try{const data=await snapshot(u);
 if(u.owner!==process.env.OFFICE_DEV_OWNER){
  data.agents=data.agents.filter(a=>a.id!==secretaryId);
  if(data.routes)delete data.routes[secretaryId];
 }
 return reply({...enabled()?await present(data,u):data,...await manualInfo(data,u.role==='ADMIN'),modelEnabled:process.env.OFFICE_AI_ENABLED==='true'})}
 catch{return reply({error:'オフィスに接続できません。'},503)}
}
export async function POST(req:Request){
 const u=await login();if(!u)return reply({error:'再ログインしてください。'},401);if(u.role!=='ADMIN')return reply({error:'管理者専用です。'},403);
 try{

  const origin=new URL(req.headers.get('origin')||'https://invalid.invalid');
  check(origin.host===req.headers.get('host')&&req.headers.get('content-type')?.startsWith('application/json'));
  const raw=await req.text();check(raw.length<=190000,'送信に失敗しました。最新版の画面で再送してください。');const b=JSON.parse(raw);
  const {action,agent,id,inventoryId,requestId}=b;
  if(agent===secretaryId)check(u.owner===process.env.OFFICE_DEV_OWNER&&action!=='assign','大原直属の秘書です。');
  check(typeof requestId==='string'&&/^[a-z0-9-]{12,80}$/i.test(requestId));
  check(!inventoryId||typeof inventoryId==='string');
  const text=typeof b.text==='string'?b.text.trim():'';
  const uid=hash(u.owner+':'+requestId),fingerprint=hash(raw),at=new Date().toISOString();
  if(action==='documentPart'){check(enabled()&&agent==='dev'&&u.role==='ADMIN');await savePiece(uid,u.owner,b.index,b.part,b.hash);return reply({ok:true})}
  const prior=await get<string>(uid,'requests');
  if(prior){check(prior===fingerprint);return reply({ok:true,id:uid})}
  const ops:Op[]=[put(uid,fingerprint,undefined,'requests'),limit(u.owner+at.slice(0,16),25)];
  let wake='';
  if(['draftRules','publishRules','teamSettings'].includes(action)){check(u.role==='ADMIN');await updateRules(await config(),person(u.owner)?.name??u.owner,b,ops);ops.push(put(at+uid,{action,actor:u.owner,at},undefined,'audit'))}
  else if(enabled()&&['pair','revoke','assign','addSpecialist'].includes(action))await manage(u,b,ops);
  else if(enabled()&&action==='manualResult'){
   check(typeof id==='string');const t=await task(id);check(t&&t.updatedAt===b.updatedAt);await manualResult(u,t,text,ops);
  }else if(action==='mailPreview'||action==='mailSend'){
   check(u.role==='ADMIN'&&typeof id==='string'&&/^[a-f0-9]{64}$/.test(id));
   const t=await task(id),cfg=await config(),health=await get<{at:number;mail:boolean}>('localHealth');
   check(t&&visible(u,t)&&!t.readOnly&&!specialist(t.agent)&&t.status==='completed'&&t.result&&!t.mailState&&t.updatedAt===b.updatedAt&&!cfg.paused);
   const manual=rules(cfg,t.agent).manualSnapshot||'';
   check(currentRules(cfg,t),'マニュアルが変更されました。最新のルールで作成し直してください。');
   const m=letter(b),digest=signature(t.id,t.updatedAt,u.owner,manual,m);
   if(action==='mailPreview'){
    await tx([put(uid,{digest,expires:Date.now()+600000},undefined,'previews')]);
    return reply({ok:true,preview:uid});
   }
   const priorPreview=typeof b.preview==='string'&&/^[a-f0-9]{64}$/.test(b.preview)?await get<{digest:string;expires:number}>(b.preview,'previews'):null;
   check(priorPreview?.digest===digest&&priorPreview.expires>Date.now()&&b.confirm===true,'送信内容を再確認してください。');
   check(health?.mail&&Date.now()-health.at<180000,'送信接続を確認してください。');
   const next=step(t,'completed','メール送信を個別承認',{mailState:'承認済み・送信待ち'});
   ops.push(...changes(next,t),guardConfig(cfg),put(id,{id,actor:u.owner,version:t.updatedAt,digest,letter:m,expires:Date.now()+300000},undefined,'outbox'),put(at+uid,{actor:u.owner,id,digest,action},undefined,'audit'));
  }else if(action==='message'){
   check(text&&text.length<=2500,'1〜2500文字で入力してください。');
   ops.push(put(at+'#'+uid,{id:uid,at,text,actor:u.owner},undefined,'chat'));
  }else if(action==='pause'||action==='settings'||action==='manual'){
   check(u.role==='ADMIN');const cfg=await config(),v=cfg.version;
   if(action==='manual'){
    const a=cfg.agents.find(x=>x.id===agent);
    check(a&&typeof b.manual==='string'&&b.manual.length<=3000);
    check(b.version===v,'設定が変更されました。下書きを控えてから開き直してください。');
    a.manual=b.manual.trim();a.manualVersion=(a.manualVersion??0)+1;
   }else if(action==='pause'){check(typeof b.paused==='boolean');cfg.paused=b.paused}
   else{
    const a=cfg.agents.find(x=>x.id===agent);check(a);
    for(const k of ['name','avatar','manager','knowledge'] as const)if(b[k]!==undefined){
     check(typeof b[k]==='string'&&b[k].length<=(k==='knowledge'?3000:64));
     a[k]=b[k].trim();
    }
    check(a.name&&a.avatar&&(!a.manager||/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(a.manager)),'管理者は正確なCognitoユーザーIDで指定してください。');
    check(new Set(cfg.agents.map(x=>x.name)).size===cfg.agents.length);
    if(b.dailyCalls!==undefined){check(Number.isInteger(b.dailyCalls)&&b.dailyCalls>=0&&b.dailyCalls<=50);cfg.dailyCalls=b.dailyCalls}
   }
   cfg.version++;ops.push(put('config',cfg,v||undefined),put(at+uid,{actor:u.owner,action,version:cfg.version,...(action==='manual'?{agent}:{})},undefined,'audit'));
  }else if(action==='task'){
   const cfg=await config();check(cfg.agents.some(a=>a.id===agent)&&(!specialist(agent)||enabled()));check(!cfg.paused,'新規起動を停止中です。');
   check(cfg.agents.filter(a=>text.includes('@'+a.name)).length<=1,'主担当を1人選んでください。');
   check(text.length<=24000,'最新版で指示書を分割送信してください。');
   const t=create(u,uid,agent,text,inventoryId||undefined);
   if(b.document){check(enabled()&&agent==='dev'&&u.role==='ADMIN');t.document=await documentFor(uid,b.document,text)}
   if(enabled()&&(agent!=='listing'||cfg.routes?.listing||b.codex))await route(t,cfg,ops);else if(b.codex===true){
    check(u.role==='ADMIN'&&(agent==='dev'||agent==='analysis'));
    t.codex=true;t.progress='ChatGPT 接続PCでの処理待ち';
   }
   ops.push(...changes(t));if(!t.codex)wake=uid;
  }else{
   check(typeof id==='string'&&/^[a-f0-9]{64}$/.test(id));
   const t=await task(id);check(t&&!t.mailState&&visible(u,t)&&b.updatedAt===t.updatedAt,'権限または最新状態を確認してください。');
   if(action==='handoff'){
    check(!t.readOnly&&!specialist(t.agent)&&t.status==='completed'&&!t.parentId&&t.actor===u.owner&&t.role===u.role&&(!t.approved||!!t.manualSnapshot)&&(await config()).agents.some(a=>a.id===agent)&&(!specialist(agent)||enabled()));
    const child=create(u,uid,agent as Agent,text||t.text,inventoryId||t.inventoryId,t);
    if(enabled()){const cfg=await config();if(agent!=='listing'||cfg.routes?.listing)await route(child,cfg,ops);}ops.push(...changes(child),...changes(step(t,'waiting_dependency','子タスクの回答待ち',{childId:child.id,privateOwner:child.privateOwner,decision:undefined,due:0,approved:undefined}),t),put(t.id,uid,undefined,'child'));
    if(!child.delivery)wake=uid;
   }else if(enabled()&&action==='reroute'){
    check(u.role==='ADMIN'&&t.delivery&&t.status==='queued'&&b.confirm===true);
    const next=step(t,'queued','再割り当て');await route(next,await config(),ops);
    check(next.delivery?.id===b.connection);ops.push(...changes(next,t));
   }else{
    check(action!=='review','回答の承認は不要です。');
    const next=transition(t,u,action,text,b.updatedAt,inventoryId);
    ops.push(...changes(next,t),put(at+uid,{actor:u.owner,action,id,version:t.updatedAt,approved:next.approved},undefined,'audit'));
    if(action==='cancel'){
     let parent=t
     const seen=new Set([t.id])
     while(parent.status==='waiting_dependency'&&parent.childId){
      const child=await task(parent.childId)
      check(child&&child.parentId===parent.id&&child.actor===t.actor&&!seen.has(child.id)&&seen.size<=5)
      if(['completed','cancelled','failed'].includes(child.status))break
      seen.add(child.id)
      ops.push(...changes(step(child,'cancelled','元の依頼が停止されました'),child))
      parent=child
     }
    }
    if(next.status==='queued'&&!next.delivery)wake=t.id;
   }
  }
  await tx(ops);if(wake)await notify(wake);
  return reply({ok:true,id:uid});
 }catch(e){return reply({error:e instanceof OfficeError?e.message:'保存結果を取得できません。最新の状態をご確認ください。'},409)}
}
