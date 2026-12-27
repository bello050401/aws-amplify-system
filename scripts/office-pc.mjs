import {existsSync,readdirSync,readFileSync,writeFileSync,mkdirSync,renameSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {setTimeout as sleep} from 'node:timers/promises'

export const owned=j=>j.agent==='dev'&&(j.directOwner===true||j.adminDesktop===true)&&!j.reply&&!j.readOnly&&!j.document
const dir=join(process.env.LOCALAPPDATA,'BELLO','office-device','desktop')
const read=p=>JSON.parse(readFileSync(p,'utf8'))
export function operate(path,action,id,body){

 if(action==='take'){
  if(!existsSync(path))return null
  for(const name of readdirSync(path).filter(n=>/^[a-f0-9-]{36}\.pending$/.test(n))){
  const pending=join(path,name)
  try{
  const job=read(pending)
  if(name!==job.id+'.pending')continue
  if(job.until<Date.now()||read(join(path,job.id+'.lease'))<Date.now())continue
  try{renameSync(pending,join(path,job.id+'.active'))}catch(e){if(e.code==='ENOENT')return null;throw e}
  return job
  }catch(e){if(e.code!=='ENOENT')throw e}
  }
  return null
 }
 if(!/^[a-f0-9-]{36}$/.test(id))throw Error('id')
 const job=read(join(path,id+'.active'))
 if(job.id!==id||job.until<Date.now()||read(join(path,id+'.lease'))<Date.now())throw Error('expired')
 if(action==='check')return 'active'
 if(!['done','blocked'].includes(action)||!body?.trim()||body.length>4000)throw Error('result')
 writeFileSync(join(path,id+'.result'),JSON.stringify({success:action==='done',body}),{flag:'wx'})
 return 'saved'
}
export async function desktop(job,signal,renew,path=dir){
 if(!(owned(job)||job.desktopTask===true&&!job.reply&&!job.document&&['analysis','listing'].includes(job.agent))||!renew)throw Error('owner')
 mkdirSync(path,{recursive:true})
 const id=randomUUID(),pending=join(path,id+'.pending'),active=join(path,id+'.active'),result=join(path,id+'.result')
 const end=Date.now()+1200000
 const lease=join(path,id+'.lease'),tmp=join(path,id+'.tmp')
 const refresh=()=>{
  writeFileSync(tmp,JSON.stringify(Math.min(end,Date.now()+55000)))
  renameSync(tmp,lease)
 }
 try{
  signal.throwIfAborted()
  refresh()
  writeFileSync(tmp,JSON.stringify({id,task:job.id,role:job.roleName,scope:job.scope,facts:job.facts,text:job.text,manual:job.manual,until:end}))
  renameSync(tmp,pending)
  while(Date.now()<end){
   signal.throwIfAborted()
   await renew()
   refresh()
   for(let i=0;i<20;i++){
    await sleep(1000,null,{signal})
    let r
    try{r=read(result)}catch(e){if(e.code==='ENOENT')continue;throw e}
    return r
   }
  }
  return {success:false,body:'PC操作の結果を確認できません。再実行前に現状を照合してください。'}
 }finally{
  for(const p of [pending,active,result,lease,tmp])rmSync(p,{force:true})
 }
}
if(resolve(process.argv[1]||'.')===fileURLToPath(import.meta.url)){
 const [action,id]=process.argv.slice(2)
 console.log(JSON.stringify(operate(dir,action,id,['done','blocked'].includes(action)?readFileSync(0,'utf8'):null)))
}