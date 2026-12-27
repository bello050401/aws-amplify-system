import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
export function develop({exe,env,cwd,signal,text,instructions,onStart,resume,temporary=false,inspect=false}){
 return new Promise((ok,no)=>{
 const p=spawn(exe,['app-server','--forced-login-method','chatgpt'],{cwd,windowsHide:true,env,stdio:['pipe','pipe','ignore'],timeout:900000,signal})
 let uiCalls=0,threadId,answer='',name=('AIオフィス 開発担当 ｜ '+text.replace(/\s+/g,' ')).slice(0,80)
 p.on('error',no);p.on('exit',()=>no(Error('history')))
 p.stdin.on('error',()=>{})
 const send=(id,method,params)=>p.stdin.write(JSON.stringify({id,method,params})+'\n')
 createInterface({input:p.stdout}).on('line',async line=>{
  try{
   const m=JSON.parse(line)
   if(m.error||m.method&&m.id!=null)throw Error('history '+m.id+' '+m.error?.code)
   if(m.id===1){
    send(undefined,'initialized')
    send(2,resume?'thread/resume':'thread/start',{...resume?{threadId:resume}:{ephemeral:temporary},cwd,model:'gpt-6.1-sol',developerInstructions:instructions,
     approvalPolicy:'never',sandbox:'read-only',
     config:{'sandbox_workspace_write.network_access':false,'features.apps':false,'features.js_repl':false,'features.shell_tool':inspect,'features.multi_agent':false,'web_search':'disabled','mcp_servers':{}}})
   }
   if(m.id===2){
    threadId=m.result.thread.id
    await onStart(threadId)
    send(3,'turn/start',{threadId,input:[{type:'text',text}],effort:'medium'})
   }
   if(m.id===3&&!resume&&!temporary)send(4,'thread/name/set',{threadId,name})
   if(m.params?.threadId!==threadId||!threadId)return
   if(m.method==='item/completed'){
    const i=m.params.item
    if(i.type==='mcpToolCall'&&i.server==='cua_repl'&&i.tool==='js'&&i.status==='completed'&&!i.error&&i.result&&!i.result.isError)uiCalls++
   }
   if(m.method==='item/completed'&&m.params.item.type==='agentMessage')answer=m.params.item.text
   if(m.method==='turn/completed'){
    if(m.params.turn.status!=='completed'||!answer.trim())throw Error('turn failed')
    ok({answer,threadId,uiCalls});p.kill()
   }
  }catch(e){no(e);p.kill()}
 })
 send(1,'initialize',{clientInfo:{name:'bello',version:'1.0.0'}})
 })
}