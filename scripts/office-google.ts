import {createServer} from 'node:http';
import {createHash,randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {readFileSync,writeFileSync,existsSync,mkdirSync,renameSync,unlinkSync} from 'node:fs';
import {getGmailCredentials} from '../lib/messaging/email/gmailSecretStore';
import {sender,rawMail,type Letter} from '../lib/office/mail';
const folder=join(process.env.LOCALAPPDATA!,'BELLO','office-mail');
const file=join(folder,'sender.dpapi');
export const scope='https://www.googleapis.com/auth/gmail.send';
export function consentError(reason:unknown){
 const code=reason instanceof Error?reason.message:'';
 switch(code){
  case 'scope':return 'Gmailの送信権限が未選択です。認証をやり直し「メールの送信」のチェックを入れてください。';
  case 'sender':return '送信元を確認できません。'+sender+' を選んでください。';
  case 'oauth':return 'Googleの認証コードを交換できませんでした。新しい認証画面からやり直してください。';
  case 'refresh':return '継続接続に必要な権限を取得できませんでした。再認証してください。';
  case 'DPAPI':return 'PCへの暗号化保存に失敗しました。';
  default:return '接続中にエラーが発生しました。メールは送信していません。';
 }
}
export const configured=()=>existsSync(file);
// Keep secrets on stdin/stdout only. Avoid loading PS7 modules in Windows PowerShell.
function protect(value:string,encrypt:boolean){
 const init="$ErrorActionPreference='Stop';[void][Reflection.Assembly]::LoadWithPartialName('System.Security');$v=[Console]::In.ReadToEnd();";
 const command=encrypt?
  "[Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($v),$null,'CurrentUser')))":
  "[Console]::Write([Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($v),$null,'CurrentUser')))";
 const ps=spawnSync(join(process.env.SystemRoot!,'System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-Command',init+command],{input:value,encoding:'utf8',windowsHide:true,timeout:15000});
 if(ps.status!==0||!ps.stdout?.trim())throw Error('DPAPI');
 return ps.stdout;
}
export function saveProtected(value:string,probe=false){
 const tmp=join(folder,randomBytes(16).toString('hex')+'.tmp');
 try{
  mkdirSync(folder,{recursive:true});
  const encrypted=protect(value,true);
  if(encrypted===value)throw Error('DPAPI');
  writeFileSync(tmp,encrypted,{flag:'wx'});
  if(protect(readFileSync(tmp,'utf8'),false)!==value)throw Error('DPAPI');
  if(!probe)renameSync(tmp,file);
 }catch{throw Error('DPAPI')}
 finally{if(existsSync(tmp))unlinkSync(tmp)}
}
async function exchange(fields:Record<string,string>){
 const c=await getGmailCredentials();if(!c)throw Error('client');
 const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({client_id:c.clientId,client_secret:c.clientSecret,...fields}),signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error('oauth');
 const a=await r.json();if(!a.scope?.split(' ').includes(scope))throw Error('scope');
 const headers={Authorization:'Bearer '+a.access_token};
 const profile=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers,signal:AbortSignal.timeout(12000)});
 const u=await profile.json();if(!profile.ok||!u.email_verified||u.email!==sender)throw Error('sender');
 return {headers,refresh:a.refresh_token};
}
export async function access(){return (await exchange({refresh_token:protect(readFileSync(file,'utf8'),false),grant_type:'refresh_token'})).headers}
export async function sendLetter(headers:{Authorization:string},m:Letter){
 const r=await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{headers:{...headers,'Content-Type':'application/json'},method:'POST',body:JSON.stringify({raw:rawMail(m)}),redirect:'error',signal:AbortSignal.timeout(20000)});
 return r.ok&&!!(await r.json()).id;
}
export async function connect(){
 saveProtected(randomBytes(180).toString('base64url'),true);
 const c=await getGmailCredentials();if(!c)throw Error('client');
 const state=randomBytes(32).toString('hex'),verifier=randomBytes(48).toString('base64url');
 const redirect='http://127.0.0.1:48173/';
 const server=createServer(async(req,res)=>{
  res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Type','text/plain; charset=utf-8');res.setHeader('Cache-Control','no-store');
  const url=new URL(req.url!,redirect);
  if(url.pathname==='/connect'){
   res.writeHead(302,{Location:'https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({client_id:c.clientId,redirect_uri:redirect,response_type:'code',access_type:'offline',prompt:'consent',scope:'openid email '+scope,login_hint:sender,state,code_challenge_method:'S256',code_challenge:createHash('sha256').update(verifier).digest('base64url')})});res.end();return;
  }
  if(url.searchParams.get('state')!==state||!url.searchParams.get('code')){res.writeHead(400);res.end('未接続');return}
  try{
   const a=await exchange({grant_type:'authorization_code',code_verifier:verifier,redirect_uri:redirect,code:url.searchParams.get('code')!});
   if(!a.refresh)throw Error('refresh');
   saveProtected(a.refresh);await access();res.end('BELLO 送信元を確認しました。送信は個別承認後のみです。');
   server.close();
  }catch(e){const message=consentError(e);console.warn(message);res.end(message)}
 });
 server.listen(48173,'127.0.0.1',()=>console.log('http://127.0.0.1:48173/connect'));
 const timer=setTimeout(()=>server.close(),7200000);server.on('close',()=>clearTimeout(timer));
}
