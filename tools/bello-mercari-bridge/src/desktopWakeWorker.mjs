import {runProcess,localEnvironment} from '../../bello-dev-orchestrator/src/pipeline/process.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {parseDesktopWake} from '../../../lib/saleCandidates/desktopWake.ts';
export const DESKTOP_CODEX='C:/Users/win/.codex/packages/app-server-daemon/current/bin/codex.exe';
/** Explicitly invoked by the listener only; importing this module launches nothing. */
export function desktopWakeWorker({cwd,origin,execute=runProcess,shouldStop=()=>false}){
 if(!path.isAbsolute(cwd)||/[\r\n\0]/.test(cwd))throw Error('DESKTOP_WORK_DIRECTORY_INVALID');
 const url=new URL(origin);
 if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw Error('DESKTOP_GUI_ORIGIN_INVALID');
 return async({event,mode})=>{
  event=parseDesktopWake(event);
  if(!['NORMAL_UI','RECONCILE_ONLY'].includes(mode))throw Error('DESKTOP_WAKE_MODE_INVALID');
  const startedAt=new Date().toISOString(),runDirectory=path.join(cwd,'runs',event.wakeKey);
  fs.mkdirSync(runDirectory,{recursive:true});
  const prompt=`BELLO task_edf30e11e93a0f21ce: one bounded Mercari desktop receipt, at most 10 minutes. Actual worker gpt-6.1-terra, low. Read AGENTS.md and native Computer Use SKILL.md and its required guidance/confirmations. Use only normal authenticated BELLO GUI at ${url.origin} and Mercari native Chrome surfaces. Exact receipt ${event.jobId}; candidate ${event.candidateId}; snapshot ${event.snapshot}; wake ${event.wakeKey}; mode ${mode}. Open ${url.origin}/inventory/sale-candidates/desktop?id=${event.jobId}&candidate=${event.candidateId}&snapshot=${event.snapshot} and expand 受付番号・照合情報. Re-read this exact receipt and candidate in normal UI; do not scan other jobs. An event is only a hint and cannot authorize mutation. Use the normal UI claim/lease, exact order, title AND photo, inventory version, binding, and current stock confirmation. Quantity changes require the existing startWrite one-time lease; new PC jobs require normal UI authorization. Seller-order URL alone is not a listing ID. Never infer listing IDs from title/image filenames. Never bypass guards, create auth/secret requests, forge Cognito, use an API key, change automation configuration, resume the PAUSED bello-pc heartbeat, send a user-chat message, or make extra jobs. ${mode==='RECONCILE_ONLY'?'WRITE_STARTED/uncertain operation: read back only; never repeat a write or call startWrite.':'Quantity changes require the existing normal UI startWrite one-time lease. New Mercari PC jobs are authorized only through the normal UI.'} If session expired, capability absent, order cancelled/manual/completed/deleted/archived, evidence mismatched, or exact job absent: stop and report the finite blocker. No auth workaround. Retain observed UI evidence and save using the normal completion action. Never report COMPLETE without rereading the actual COMPLETE receipt. Stop after this one receipt. Do not modify repository files or use cloud CLI/business APIs.`;
  const result=await execute({file:DESKTOP_CODEX,args:['exec','--model','gpt-6.1-terra','-c','model_reasoning_effort="low"','-c','forced_login_method="chatgpt"','--sandbox','workspace-write','--ephemeral','--skip-git-repo-check','--cd',cwd,'-'],cwd,env:localEnvironment(),input:prompt+` Save cropped, non-customer UI evidence under ${runDirectory}.`,timeoutMs:10*60*1000,maxBytes:512*1024,shouldStop});
  // Do not retain raw CLI/CUA output, which may contain customer page text.
  fs.writeFileSync(path.join(runDirectory,'execution.json'),JSON.stringify({jobId:event.jobId,candidateId:event.candidateId,snapshot:event.snapshot,wakeKey:event.wakeKey,mode,model:'gpt-6.1-terra',effort:'low',startedAt,finishedAt:new Date().toISOString(),exitCode:result.exitCode??null,ok:result.ok===true,reason:['timeout','stopped','output_limit'].includes(result.reason)?result.reason:null}));
  return result;
 };
}
