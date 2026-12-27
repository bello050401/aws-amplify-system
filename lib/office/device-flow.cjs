const assert=require('node:assert/strict'),crypto=require('node:crypto')
module.exports=async({api,user,post,snapshot,records})=>{
 const owner=user.owner,account='a'.repeat(64)
 Object.assign(process.env,{OFFICE_DEVICES:'1',OFFICE_DEV_OWNER:owner,OFFICE_DIRECTORY:JSON.stringify({[owner]:{name:'大原',account,automatic:['dev','analysis']},other:{name:'市川',account:'b'.repeat(64)}})})
 const newDevice=(account)=>{
  const id=crypto.randomUUID(),{publicKey,privateKey}=crypto.generateKeyPairSync('ed25519')
  let seq=Date.now()
  return {id,pub:publicKey.export({type:'spki',format:'pem'}),send:(extra={})=>{
   const raw=JSON.stringify({id,desktopV2:true,state:'ready',account,seq:seq=Math.max(seq+1,Date.now()),...extra})
   return api.poll(raw,crypto.sign(null,Buffer.from(raw),privateKey).toString('base64'))
  }}
 }
 const d=newDevice(account),other=newDevice('b'.repeat(64))
 const directory=JSON.parse(process.env.OFFICE_DIRECTORY);directory[owner].devKey=crypto.createHash('sha256').update(d.pub).digest('hex');process.env.OFFICE_DIRECTORY=JSON.stringify(directory)
 const pair=async(device,agents)=>{
  const code=crypto.randomUUID()
  assert.equal((await post({action:'pair',agents,code})).status,200)
  const body={code,device:'TEST',pub:device.pub}
  assert.ok((await device.send(body)).paired)
  await assert.rejects(newDevice(account).send(body))
  await device.send()
 }
 const state=async()=>await (await api.GET()).json()
 const assign=async(agent,connection)=>post({action:'assign',agent,connection,version:(await state()).version})
 await assert.rejects(pair(newDevice(account),['dev']))
 await pair(d,['dev','analysis'])
 await assert.rejects(pair(newDevice(account),['dev']))
 assert.equal((await assign('dev',d.id)).status,409)
 assert.equal((await assign('analysis',d.id)).status,200)
 assert.deepEqual((await state()).agents.slice(0,2).map(a=>a.connection.name),['大原','大原'])
 const secret='specialist-5ec0a0a000000001'
 const cfg=records.get('OFFICE#BELLO#room config').data
 cfg.agents.push({id:secret,name:'専属秘書',avatar:'📝',knowledge:'整理',manager:owner})
 cfg.routes[secret]={...cfg.routes.analysis}
 records.get('OFFICE#BELLO#devices '+d.id).data.agents.push(secret)
 assert((await state()).agents.some(a=>a.id===secret))
 user.owner='other';user.role='ADMIN'
 assert((await state()).agents.some(a=>a.id===secret))
 const secretRequest=await (await post({action:'task',agent:secret,text:'予定整理'})).json()
 assert(secretRequest.ok)
 const secretaryJob=(await d.send()).job
 assert.equal(secretaryJob.id,secretRequest.id)
 assert(secretaryJob.readOnly);assert.equal(secretaryJob.desktopTask,true)
 assert((await d.send({attempt:secretaryJob.attempt,result:'予定の整理案'})).accepted)
 assert((await snapshot()).some(t=>t.id===secretRequest.id))
 user.owner=owner;assert(!(await snapshot()).some(t=>t.id===secretRequest.id));user.owner='other'
 await pair(other,['listing'])
 user.owner=owner;user.role='ADMIN'
 assert.equal((await assign('listing',other.id)).status,200)
 await d.send({state:'limit'})
 assert.equal((await state()).agents[0].connection.state,'利用上限')
 await d.send({state:'offline'})
 assert.equal((await state()).agents[0].connection.state,'オフライン')
 const live=process.env.OFFICE_LOCAL_PROOF==="1";const submitted=live?await require("./device-mobile.cjs").submit(api):await (await post({action:'task',agent:'dev',text:'検証用ファイルを作成'})).json()
 assert(submitted.ok)
 assert(!records.has('OFFICE#BELLO#pending '+submitted.id))
 await api.run(submitted.id,async()=>assert.fail())
 assert((await d.send({account:'c'.repeat(64)})).stop)
 assert.equal((await state()).agents[0].connection.state,'再認証必要')
 await assert.rejects(other.send({id:d.id}))
 user.owner='other';user.role='ADMIN'
 assert((await other.send()).wait)
 assert.equal((await snapshot()).some(t=>t.id===submitted.id),true)
 assert((await (await post({action:'task',agent:'listing',text:'説明文'})).json()).ok)
 const inbox=(await state()).inbox
 assert.equal(inbox.length,1)
 assert.equal((await post({action:'manualResult',id:inbox[0].id,updatedAt:inbox[0].updatedAt,text:'本人の回答'})).status,200)
 assert.equal((await state()).inbox.length,0)
 assert.equal((await snapshot()).find(t=>t.id===inbox[0].id).status,'completed')
 user.owner=owner;user.role='ADMIN'
 const {job}=await d.send()
 assert.equal(job.id,submitted.id)
 assert((await d.send()).stop)
 const result={attempt:job.attempt,result:live?await require('./device-mobile.cjs').run(job,d):'検証結果'}
 assert((await d.send(result)).accepted);assert.equal((await snapshot()).find(t=>t.id===job.id).result,result.result)
 assert((await d.send(result)).stop)
 assert.equal((await snapshot()).find(t=>t.id===job.id).status,'completed')
 if(!live){
  const submit=async(agent,text)=>(await (await post({action:'task',agent,text,inventoryId:'test-product-id'})).json()).id
  const send=extra=>d.send({parallel:true,...extra})
  const ownerDevice=records.get('OFFICE#BELLO#devices '+d.id).data
  const cfg=records.get('OFFICE#BELLO#room config').data
  const prior=cfg.routes.listing
  ownerDevice.agents.push('listing')
  directory[owner].automatic.push('listing')
  process.env.OFFICE_DIRECTORY=JSON.stringify(directory)
  cfg.routes.listing=cfg.routes.dev
  const draft=await (await post({action:'task',agent:'listing',text:'出品タイトル案'})).json()
  const dailyKey='OFFICE#BELLO#deviceUsage '+d.id+new Date(Date.now()+32400000).toISOString().slice(0,10)
  const previousUsage=records.get(dailyKey)
  records.set(dailyKey,{data:50})
  const callKey='OFFICE#BELLO#calls '+draft.id
  records.set(callKey,{data:5})
  const seqBefore=records.get('OFFICE#BELLO#devices '+d.id).data.seq
  const listing=(await send()).job
  assert(records.get('OFFICE#BELLO#devices '+d.id).data.seq>seqBefore)
  assert.equal(records.get('OFFICE#BELLO#room task#'+draft.id).data.status,'running')
  if(previousUsage)records.set(dailyKey,previousUsage);else records.delete(dailyKey)
  assert.equal(records.get(callKey).data,6)
  assert.equal(listing.id,draft.id)
  assert.equal(listing.readOnly,true)
  assert.match(listing.facts,/在庫未指定/)
  assert((await send({attempt:listing.attempt,result:'説明案'})).accepted)
  cfg.routes.listing=prior
  records.get('OFFICE#BELLO#devices '+d.id).data.agents.pop()
  directory[owner].automatic.pop()
  process.env.OFFICE_DIRECTORY=JSON.stringify(directory)
  user.owner='other'
  const admin=await submit('dev','他管理者からの調査')
  const started=(await send()).job
  assert.equal(started.id,admin)
  assert.equal(started.directOwner,false);assert.equal(started.adminDesktop,true)
  user.role='EDITOR'
  await assert.rejects(send({attempt:started.attempt,result:'降格後の回答'}))
  user.role='ADMIN'
  assert((await send({attempt:started.attempt,result:'管理者の結果'})).accepted)
  user.owner=owner
  const first=await submit('dev','開発担当並行確認')
  const dev=(await send()).job
  assert.equal(dev.id,first)
  const waiting=await submit('dev','同じ担当の次の依頼')
  const second=await submit('analysis','分析担当並行確認')
  const analysis=(await send()).job
  assert.equal(analysis.id,second)
  assert.notEqual(dev.attempt,analysis.attempt)
  assert((await send()).wait)
  assert((await send({attempt:dev.attempt})).continue)
  assert((await send({attempt:analysis.attempt,result:'分析完了'})).accepted)
  assert((await send({attempt:analysis.attempt,result:'再送'})).stop)
  assert((await send()).wait)
  assert((await send({attempt:dev.attempt,result:'開発完了'})).accepted)
  const next=(await send()).job
  assert.equal(next.id,waiting)
  assert((await send({attempt:next.attempt,result:'次の依頼完了'})).accepted)
 }
 for(const [i,body] of ['共通指示A','共通指示B','共通指示A'].entries()){
 const version=(await state()).version,draftVersion=i*2
 assert.equal((await post({action:'draftRules',version,draftVersion,body})).status,200)
 assert.equal((await state()).common?.version??0,i)
 assert.equal((await post({action:'publishRules',version,draftVersion:draftVersion+1,body,confirm:true})).status,200)
 assert.equal((await state()).common.version,i+1)
 }
 for(const text of [process.env.OFFICE_TEST_DOC?require('node:fs').readFileSync(process.env.OFFICE_TEST_DOC,'utf8').trim():'指示書'.repeat(3111),'長文🪑'.repeat(16000)]){
 const requestId=crypto.randomUUID(),hash=crypto.createHash('sha256').update(text).digest('hex'),parts=text.match(/[\s\S]{1,24000}/g)
 const large=parts.length>1
 if(large)for(const [index,part] of parts.entries())assert.equal((await post({action:'documentPart',agent:'dev',requestId,part,index,hash})).status,200)
 const submitted=await (await post({action:'task',agent:'dev',requestId,text:large?text.slice(0,200):text,document:large?{count:parts.length,size:text.length,hash}:undefined})).json()
 if(large)assert(!(await d.send()).job)
 const {job}=await d.send({documents:true})
 assert.equal(job.id,submitted.id);assert.match(job.manual,/共通指示A/)
 const {hydrate}=await import('../../scripts/office-device.mjs')
 assert.equal((await hydrate(job,readPart=>d.send({attempt:job.attempt,readPart}))).text,text)
 assert((await d.send({attempt:job.attempt,result:'全文一致'})).accepted)
 }
 const mode=async cooperation=>assert.equal((await post({action:'teamSettings',version:(await state()).version,agent:'analysis',cooperation,skills:'販売分析',operations:'参照',exclude:'送信',inputs:'年月',outputs:'金額',scope:'社内',depth:3,count:10})).status,200)
 await mode('active')
 await post({action:'task',agent:'dev',text:'月間集計の相談',inventoryId:'abcd1234'})
 const parent=(await d.send()).job
 assert(!parent.options.some(x=>x.id===secret))
 assert(parent.options.some(x=>x.id==='analysis'))
 assert((await d.send({attempt:parent.attempt,result:'相談',decision:{action:'consult',target:'analysis',reason:'集計',request:'2026-12 月間確認',expected:'金額',condition:'確認済み',minutes:30,wait:true}})).accepted)
 const child=(await d.send()).job
 assert.equal(child.agent,'analysis');assert(child.readOnly);assert.match(child.manual,/共通指示A/)
 assert((await d.send({attempt:child.attempt,result:'確認済みです'})).accepted)
 await api.runOffice()
 const resumed=(await d.send()).job
 assert.equal(resumed.id,parent.id);assert.match(resumed.reply,/確認済みです/)
 assert((await d.send({attempt:resumed.attempt,result:'照合完了'})).accepted)
 assert(!records.has('OFFICE#BELLO#pending '+parent.id))
 for(const cancel of [false,true]){
  await post({action:'task',agent:'dev',text:'担当移管テスト',inventoryId:'abcd1234'})
  const origin=(await d.send()).job
  assert((await d.send({attempt:origin.attempt,result:'移管',decision:{action:'transfer',target:'analysis',reason:'分析',request:'2026-12 月間確認',expected:'月額',condition:'照合',minutes:30,wait:true}})).accepted)
  const current=async()=> (await snapshot()).find(t=>t.id===origin.id)
  assert.equal((await current()).responsible,'dev')
  const accepted=(await d.send()).job
  assert.equal((await current()).responsible,'analysis')
  if(cancel){
   assert.equal((await post({action:'cancel',id:origin.id,updatedAt:(await current()).updatedAt})).status,200)
   assert((await d.send({attempt:accepted.attempt,result:'遅延回答'})).stop)
   assert.equal((await snapshot()).find(t=>t.id===accepted.id).status,'cancelled')
  }else{
   assert((await d.send({attempt:accepted.attempt,result:'月額確認'})).accepted)
   await api.runOffice()
   assert.equal((await current()).status,'completed')
   assert.equal((await current()).result,'月額確認')
  }
 }
 if(process.env.OFFICE_TEAM_PROOF==='1'){
  const {execute}=await import('../../scripts/office-device.mjs')
  const created=await (await post({action:'task',agent:'dev',text:'2026-12の月間確認について、まず経営分析担当に相談して、検証用チェアの金額の根拠を確認してください。相談の回答を受けた後は追加調査せず、受け取った結果と不足情報を要約して完了してください。質問への回答のみ。',inventoryId:'abcd1234'})).json()
  for(const role of ['dev','analysis','dev']){
   const {job}=await d.send()
   assert.equal(job?.agent,role)
   const timer=setInterval(()=>d.send({attempt:job.attempt}),25000)
   try{
    const result=await execute(job,AbortSignal.timeout(300000))
    const output=typeof result==='string'?{result}:result
    console.log('Staging',role,output.decision?.action,output.result.slice(0,100))
    assert((await d.send({attempt:job.attempt,...output})).accepted)
   }finally{clearInterval(timer)}
   await api.runOffice()
  }
  const history=(await snapshot()).filter(t=>t.root===created.id)
  require('fs').writeFileSync('artifacts/team-proof.json',JSON.stringify(history,null,2))
  assert.equal(history.find(t=>t.id===created.id).decision.action,'consult');assert.equal(history.length,2);assert(history.every(t=>t.status==='completed'))
 }
 const add=()=>post({action:'addSpecialist',name:'検品担当',skills:'検品',...additional})
 const additional={version:(await state()).version}
 assert.equal((await add()).status,200)
 assert.equal((await add()).status,409)
 const custom=(await state()).agents.find(a=>a.name==='検品担当')
 assert(custom.id.startsWith('specialist-'))
 await post({action:'task',agent:custom.id,text:'検品の手順'})
 const specialist=(await d.send()).job
 assert.match(specialist.manual,/共通指示A/)
 assert.equal(specialist.directOwner,false);assert.equal(specialist.readOnly,true)
 user.owner='other';assert(!(await snapshot()).some(t=>t.id===specialist.id));user.owner=owner
 assert.equal(specialist.roleName,'検品担当')
 assert((await d.send({attempt:specialist.attempt,result:'下書き'})).accepted)
 await mode('off')
 const second=await (await post({action:'task',agent:'dev',text:'期限切れ試験'})).json()
 const lease=await d.send()
 assert.equal(lease.job.id,second.id)
 const stamp=Date.now
 try{
  const expired=stamp()+95000
  Date.now=()=>expired
  assert.equal((await state()).agents[0].connection.state,'オフライン')
  await api.runOffice()
  assert.equal((await snapshot()).find(t=>t.id===second.id).status,'failed')
 }finally{Date.now=stamp}
 assert((await d.send({attempt:lease.job.attempt,result:'late'})).stop)
 assert.equal((await post({action:'revoke',connection:d.id})).status,200)
 await assert.rejects(d.send())
 assert.equal((await state()).agents[0].connection.state,'停止中')
 console.log('PASS two keys / route / offline / auth / isolated inbox / lease / duplicate / revoke')
}