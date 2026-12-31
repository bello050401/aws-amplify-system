const {DynamoDBClient}=require('@aws-sdk/client-dynamodb'),{DynamoDBDocumentClient,GetCommand,QueryCommand}=require('@aws-sdk/lib-dynamodb'),db=DynamoDBDocumentClient.from(new DynamoDBClient({region:'us-west-2',profile:'Bello',maxAttempts:2})),
sales='amplify-d4hkkg7dty2du-claudeinventorymanagementsystem5vb-PurchaseNotificationsDF9E0035-1LOPVUVUESZHX-CandidatesD2043412-1G2QDUIMMLZMX',
office='amplify-d4hkkg7dty2du-claudeinventorymanagementsystem5vbvc7-bra-InquiryRuntime66216E40-I6GGYXM8PPIO-InboxA8E05DC3-10EK9UF80OI1T',
get=async(TableName,Key)=>(await db.send(new GetCommand({TableName,Key,ConsistentRead:true}))).Item,
room=async(sk,part='room')=>(await get(office,{pk:'OFFICE#BELLO#'+part,sk}))?.data,hash=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
const fs=require('node:fs'), path=require('node:path')
const dir=path.resolve(__dirname,'../artifacts/office-sale-runs')
const agent='specialist-3cb362a16ac96f76'
const valid=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
function stalled(o,c,a,now){
 if(o.facts.waitingPayment||o.facts.pending?.includes('WAITING_PAYMENT'))return false
 if(!o.facts.pending?.length&&!(c.state==='PENDING'&&a.state==='SALE_AUTO_ACTIVE'))return false
 return now-Date.parse(o.pendingSince??c.receivedAt)>=60000
}
function decide(t,o,c,a,config,enabled,attempt,now=Date.now()){
 const id=c?.id
 if(!valid(id)||!['BASE','MERCARI','YAHOO'].includes(c.channel)||!['GMAIL','BASE_API'].includes(c.source)
  ||!['PENDING','DONE'].includes(c.state)||!(Date.parse(c.receivedAt)>=Math.max(Date.parse('2026-12-30T13:47:30Z'),a?.officeOwner&&(a.state==="SALE_AUTO_COMPLETE"&&c.state==="DONE"||a.reason==="TRADE_ASSESSMENT"&&c.state==="PENDING")?0:now-86400000)&&Date.parse(c.receivedAt)<=now)
  ||!enabled?.enabled||!(Date.parse(c.receivedAt)>=Date.parse(enabled.enabledAt))
  ||config?.paused!==false||!config.agents?.some(x=>x.id===agent&&!x.paused)
  ||t?.agent!==agent||t.responsible!==agent||t.role!=='ADMIN'||t.kind!=='automatic_sale_sale'
  ||!['sale','sale:retry'].some(p=>t.id===hash('sale-office-v1:'+id+':'+p))
  ||o?.id!=='OFFICE_SALE:'+id||t.sourceEvent!==o.id||o.candidateId!==id||o.facts?.channel!==c.channel
  ||o.facts.candidateId!==id||o.facts.candidateState!==c.state||a?.candidateId!==id||a.id!=='AUTO:'+id)return 'BLOCK'
 if(attempt!==undefined&&(!attempt||t.status!=='running'||t.lease!==attempt||!(t.expires>now)||t.delivery?.config!==config.version))return 'BLOCK'
 if(t.status==='running'&&!(t.expires>now)||!['running','completed'].includes(t.status))return 'BLOCK'
 if(o.state==='OFFICE_SALE_COMPLETE')return 'CLOSED'
 if(o.state!=='OFFICE_SALE_ACTIVE')return 'BLOCK'
 if(a.state==='SALE_AUTO_ATTENTION'||o.facts.issues?.length||stalled(o,c,a,now))return 'SCREEN_CHECK'
 return 'VERIFY'
}
function matchesRoute(local,r,delivery,version){
 return Boolean(local?.dev&&r?.id&&Number.isSafeInteger(r.version)&&Number.isSafeInteger(version)&&local.id===r.id&&delivery?.id===r.id&&r.version===delivery.version&&delivery.config===version)
}
async function inspect(taskId,attempt){
 if(!valid(taskId))throw Error('id')
 const t=await room('task#'+taskId),id=t?.sourceEvent?.slice(12)
 if(!valid(id)||t.id!==taskId)return {action:'BLOCK'}
 const [o,c,a,config,enabled]=await Promise.all(['OFFICE_SALE:'+id,id,'AUTO:'+id].map(id=>get(sales,{id})).concat([room('config'),get(sales,{id:'AUTOMATION_CONFIG'})]))
 const route=config?.routes?.[agent]
 const local=JSON.parse(fs.readFileSync(path.join(process.env.LOCALAPPDATA,'BELLO','office-device','device.dpapi.paired'),'utf8'))
 if(!matchesRoute(local,route,t.delivery,config.version))return {action:'BLOCK'}
 const device=await room(route.id,'devices')
 if(!device||device.id!==route.id||device.revoked||device.state!=='ready'||!device.agents.includes(agent)||!(Date.now()-device.last<90000))return {action:'BLOCK'}
 const now=Date.now(),action=decide(t,o,c,a,config,enabled,attempt,now)
 if(action==='BLOCK')return {action}
 const screen=action==='SCREEN_CHECK'?screenDetails(o,c,a,now):{}
 if(action==='SCREEN_CHECK'&&c.channel==='MERCARI'&&c.state==='PENDING'&&c.senderAuthenticated===true&&/^order_[A-Za-z0-9]{22}$/.test(c.orderId)){
  const jobId=hash(JSON.stringify(['BELLO_DESKTOP_V1','IDENTIFY_SALE',id,'ORDER:'+c.orderId]))
  const j=await get('BelloEconveniWorkflow',{pk:'SALE_DESKTOP#'+jobId})
  if(j?.candidateId===id&&j.id===jobId&&j.orderId===c.orderId&&j.purpose==='IDENTIFY_SALE'&&valid(j.snapshot)&&j.state==='WAITING'&&!j.writeStartedAt){
   screen.receipt='/inventory/sale-candidates/desktop?id='+jobId+'&candidate='+id+'&snapshot='+j.snapshot
   screen.orderId=c.orderId
  }
 }
 return {...screen,action,taskId,id,channel:c.channel,version:a.version,phase:a.state,ec:o.facts.ecState,zaico:o.facts.zaicoState,remaining:o.facts.remainingQuantity,issues:o.facts.issues?.length,pending:o.facts.pending?.length}
}
function screenDetails(o,c,a,now){
 const code=x=>typeof x==='string'&&/^[A-Z][A-Z0-9_]{0,79}$/.test(x)
 const pending=(o.facts.pending||[]).filter(code).sort()
 const issues=(o.facts.issues||[]).filter(code).sort()
 const since=o.pendingSince??c.receivedAt
 const reason=code(a.reason)?a.reason:issues[0]||pending[0]||'SALE_PENDING'
 // One request per unresolved stage across retries and heartbeat writes.
 const screenId=hash(JSON.stringify(['screen-v1',c.id,c.channel,c.state,since,reason,pending,issues]))
 return {screenId,since,reason,stalled:stalled(o,c,a,now),autoPhase:code(a.phase)?a.phase:undefined,pendingCodes:pending,issueCodes:issues}
}
function handoff(row,root=dir){
 if(row.action!=='SCREEN_CHECK'||!valid(row.screenId)||!valid(row.id)||!valid(row.taskId))return
 const folder=path.join(root,'screen-checks')
 fs.mkdirSync(folder,{recursive:true})
 const file=path.join(folder,row.screenId+'.json')
 const temp=file+'.'+require('node:crypto').randomUUID()+'.tmp'
 // Publish only complete files. A concurrent tick may already own this request.
 fs.writeFileSync(temp,JSON.stringify({...row,agent,at:new Date().toISOString()}),{flag:'wx',flush:true})
 try{fs.linkSync(temp,file);return 'created'}
 catch(e){
  if(e.code!=='EEXIST')throw e
  const old=JSON.parse(fs.readFileSync(file,'utf8'))
  if(old.id!==row.id||old.screenId!==row.screenId||old.action!=='SCREEN_CHECK')throw Error('screen request mismatch')
  return 'existing'
 }finally{fs.unlinkSync(temp)}
}
async function assign(job,signal){
 const row=await inspect(job.id,job.attempt||'')
 signal.throwIfAborted()
 if(row.action==='BLOCK'||row.action==='CLOSED')return '担当の実行条件を確認できないか検算済みのため、新規操作なし。'
 fs.mkdirSync(dir,{recursive:true})
 try{fs.writeFileSync(path.join(dir,row.taskId+'.json'),JSON.stringify({...row,at:new Date().toISOString()}),{flag:'wx'})}
 catch(e){if(e.code!=='EEXIST')throw e}
 handoff(row)
 return '売却担当の実行記録 '+row.id+' / '+row.channel+' / '+row.phase+' / '+row.action+'。販路とZAICO検算の完了は別途確認。'
}
async function queue(finalChecks=false){
 const rows=[],seen=new Set()
 // Resume only existing, authenticated office tasks after a device restart.
 let cursor
 do{
  const page=await db.send(new QueryCommand({TableName:sales,IndexName:'ByState',KeyConditionExpression:'#s=:s AND receivedAt>=:start',ExpressionAttributeNames:{'#s':'state'},ExpressionAttributeValues:{':s':'OFFICE_SALE_ACTIVE',':start':new Date(Math.max(Date.parse('2026-12-30T13:47:30Z'),finalChecks?Date.parse('2026-12-31T10:40:00Z'):Date.now()-86400000)).toISOString()},ExclusiveStartKey:cursor}))
  for(const item of page.Items||[]){
   const id=item.id?.slice(12)
   if(!valid(id))continue
   const flow=await room(id,'saleWorkflows')
   if(!flow||flow.status!=='OPEN')continue
   const taskId=flow.saleRetry||hash('sale-office-v1:'+id+':sale')
   const row=await inspect(taskId)
   if(row.action==='CLOSED')continue
   seen.add(id)
   rows.push(row.action==='BLOCK'?{action:'BLOCK',taskId}:row)
  }
  cursor=page.LastEvaluatedKey
 }while(cursor)
 if(!fs.existsSync(dir))return rows
 for(const f of fs.readdirSync(dir)){
  if(!/^[a-f0-9]{64}\.json$/.test(f))continue
  const ticket=JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'))
  if(seen.has(ticket.id)||Date.now()-Date.parse(ticket.at)>86400000)continue
  const row=await inspect(ticket.taskId)
  if(row.action==='BLOCK'||row.taskId+'.json'!==f||row.id!==ticket.id){rows.push({action:'BLOCK',taskId:ticket.taskId});continue}
  if(row.action!=='CLOSED')rows.push(row)
 }
 return rows
}
function eligible(c,a){
 return c?.state==='PENDING'&&!c.result&&c.senderAuthenticated===true&&c.orderLineCount===1&&
 !!c.externalListingId&&a?.state==='SALE_AUTO_ATTENTION'&&a.reason==='NOT_UNIQUE'&&!a.bindingRecoveryVersion&&!a.saleAt&&!a.retryRequested&&
 (c.channel!=='YAHOO'||Boolean(c.yahooAuthenticatedWonAt&&c.yahooEvents?.WON))
}
// Re-enter the existing validator once. No sale or channel mutation here.
async function resume(row){
 const c=await get(sales,{id:row.id}),a=await get(sales,{id:'AUTO:'+row.id})
 if(!eligible(c,a)||a.version!==row.version)return
 const match=await require('./office-sale-reconcile.cjs').exactBinding(c.channel,c.externalListingId)
 if(!match)return
 const check=await inspect(row.taskId)
 if(check.action!=='SCREEN_CHECK'||check.version!==row.version)return
 const t=await room('task#'+row.taskId)
 const {TransactWriteCommand}=require('@aws-sdk/lib-dynamodb')
 const guard=(TableName,Key,ConditionExpression,ExpressionAttributeValues,ExpressionAttributeNames)=>({ConditionCheck:{TableName,Key,ConditionExpression,ExpressionAttributeValues,ExpressionAttributeNames}})
 await db.send(new TransactWriteCommand({TransactItems:[
 guard(office,{pk:'OFFICE#BELLO#room',sk:'config'},'#d.paused=:off AND #d.#v=:v',{':off':false,':v':t.delivery.config},{'#d':'data','#v':'version'}),
 guard(office,{pk:'OFFICE#BELLO#room',sk:'task#'+row.taskId},'#d.updatedAt=:at AND #d.#s=:done',{':at':t.updatedAt,':done':'completed'},{'#d':'data','#s':'status'}),
 guard(sales,{id:'AUTOMATION_CONFIG'},'enabled=:yes',{':yes':true}),
 guard(sales,{id:c.id},'#s=:p AND updatedAt=:at AND attribute_not_exists(#r)',{':p':'PENDING',':at':c.updatedAt},{'#s':'state','#r':'result'}),
 {Update:{TableName:sales,Key:{id:a.id},ConditionExpression:'#v=:old AND #s=:hold AND attribute_not_exists(bindingRecoveryVersion)',UpdateExpression:'SET #s=:active, nextAt=:zero, bindingRecoveryVersion=:one, updatedAt=:now, #v=:new, officeSaleTaskId=:task',ExpressionAttributeNames:{'#s':'state','#v':'version'},ExpressionAttributeValues:{':old':a.version,':hold':'SALE_AUTO_ATTENTION',':active':'SALE_AUTO_ACTIVE',':zero':0,':one':1,':now':new Date().toISOString(),':new':require('crypto').randomUUID(),':task':row.taskId}}}
 ]}))
 row.resumed=true
}
async function run(){
 process.env.SALE_CANDIDATES_TABLE=sales
 process.env.CONVERSATION_TABLE_NAME='Conversation-j6up24p7lnczdmklzjdt3vrp4y-NONE'
 process.env.AWS_PROFILE='Bello'
 process.env.AWS_REGION='us-west-2'
 const rows=await queue()
 for(const row of rows){
  if(row.action==='SCREEN_CHECK'){
   const fresh=await inspect(row.taskId)
   if(fresh.action!=='SCREEN_CHECK'||fresh.screenId!==row.screenId)continue
   try{row.handoff=handoff(fresh)}catch(e){row.handoffError=e.name}
  }
  if(row.id&&row.phase==='SALE_AUTO_ATTENTION'){
   try{await resume(row)}catch(e){row.resumeError=e.name}
  }
  if(!row.id||row.channel!=='YAHOO'||row.phase!=='SALE_AUTO_ACTIVE')continue
  const plan=await get('BelloEconveniWorkflow',{pk:'SALE_EC#'+row.id})
  if(plan?.actor!=='BELLO_SALE_AUTOMATION'||plan.candidateId!==row.id||plan.soldChannel!=='YAHOO'||!plan.quantityDeferred||!['ATTENTION','REVIEW'].includes(plan.state))continue
  const current=await inspect(row.taskId)
  if(current.version!==row.version||!['VERIFY','SCREEN_CHECK'].includes(current.action))continue
  process.env.SALE_CANDIDATES_TABLE=sales
  process.env.CONVERSATION_TABLE_NAME='Conversation-j6up24p7lnczdmklzjdt3vrp4y-NONE'
  process.env.AWS_PROFILE='Bello'
  process.env.AWS_REGION='us-west-2'
  try{row.reconciled=await require('./office-sale-reconcile.cjs').reconcile(plan)}
  catch(e){row.reconcileError=e.name;console.error(e.message.slice(0,125))}
 }
 return rows
}
module.exports={handoff,screenDetails,matchesRoute,run,eligible,decide,inspect,assign,queue}
if(require.main===module)queue().then(x=>console.log(JSON.stringify(x))).catch(e=>{console.error(e.name);process.exitCode=1})
