const {test}=require('node:test'),assert=require('node:assert/strict')
const {decide}=require('./office-sale-role.cjs')
const id='a'.repeat(64),agent='specialist-3cb362a16ac96f76',now=Date.parse('2026-12-30T14:01:00Z')
const task=require('crypto').createHash('sha256').update('sale-office-v1:'+id+':sale').digest('hex')
function setup(channel='BASE'){
 return [{id:task,agent,responsible:agent,kind:'automatic_sale_sale',role:'ADMIN',sourceEvent:'OFFICE_SALE:'+id,status:'running',lease:'l',expires:now+90000,delivery:{config:1}},
 {id:'OFFICE_SALE:'+id,state:'OFFICE_SALE_ACTIVE',candidateId:id,facts:{channel,candidateId:id,candidateState:'DONE',issues:[]}},
 {id,channel,state:'DONE',source:channel==='BASE'?'BASE_API':'GMAIL',receivedAt:'2026-12-30T14:00:00Z'},
 {id:'AUTO:'+id,candidateId:id,state:'SALE_AUTO_ACTIVE'},{version:1,paused:false,agents:[{id:agent}]},{enabled:true,enabledAt:'2026-11-01T00:00:00Z'},'l',now]
}
for(const channel of ['BASE','MERCARI','YAHOO'])test(channel,()=>{
 const x=setup(channel);assert.equal(decide(...x),'VERIFY')
 x[3].state='SALE_AUTO_ATTENTION';assert.equal(decide(...x),'SCREEN_CHECK')
 x[1].state='OFFICE_SALE_COMPLETE';assert.equal(decide(...x),'CLOSED')
})
for(const [i,patch] of [[0,{agent:'dev'}],[0,{lease:'wrong'}],[0,{expires:now}],[0,{status:'cancelled'}],[0,{id:'b'.repeat(64)}],[1,{candidateId:'wrong'}],[2,{channel:'DIRECT'}],[2,{receivedAt:'2026-12-29T13:00:00Z'}],[3,{candidateId:'wrong'}],[4,{paused:true}],[4,{version:2}],[5,{enabled:false}]])test(JSON.stringify(patch),()=>{
 const x=setup();Object.assign(x[i],patch);assert.equal(decide(...x),'BLOCK')
})
const {eligible}=require('./office-sale-role.cjs')
test('only authenticated missing links can request normal revalidation once',()=>{
 const c={state:'PENDING',senderAuthenticated:true,orderLineCount:1,externalListingId:'123',channel:'BASE'}
 const a={state:'SALE_AUTO_ATTENTION',reason:'NOT_UNIQUE'}
 assert.equal(eligible(c,a),true)
 for(const patch of [{saleAt:'yesterday'},{bindingRecoveryVersion:1},{retryRequested:true},{reason:'EC_REVIEW_REQUIRED'}])assert.ok(!eligible(c,{...a,...patch}))
 for(const patch of [{channel:'YAHOO'},{senderAuthenticated:false},{orderLineCount:2},{result:{}}])assert.ok(!eligible({...c,...patch},a))
})
test('never process non-stop or outstanding secondary listing',async()=>{
 process.env.CONVERSATION_TABLE_NAME='Conversation-test'
 if(!require('node:fs').existsSync(require('node:path').join(__dirname,'office-sale-reconcile.cjs')))require('node:child_process').execFileSync(process.execPath,['scripts/build-office-sale.cjs'],{cwd:require('node:path').resolve(__dirname,'..')})
 const {reconcile}=require('./office-sale-reconcile.cjs')
 const p={remaining:0,availableQuantity:0,state:'ATTENTION',soldChannel:'YAHOO',listingIds:{BASE:'123'},rows:[{channel:'BASE',externalId:'123',operation:'STOP'},{channel:'MERCARI_SHOPS',state:'READY'}]}
 assert.equal(await reconcile(p),undefined)
 assert.equal(await reconcile({...p,remaining:1}),undefined)
})
test('role rejects another computer and stale routing',()=>{
 const {matchesRoute}=require('./office-sale-role.cjs')
 const cfg={id:'pc',version:3},delivery={...cfg,config:4}
 assert.ok(matchesRoute({dev:true,id:'pc'},cfg,delivery,4))
 assert.ok(!matchesRoute({dev:true,id:'other'},cfg,delivery,4))
 assert.ok(!matchesRoute({dev:true,id:'pc'},cfg,{...delivery,version:2},4))
 assert.ok(!matchesRoute({dev:true,id:'pc'},cfg,{...delivery,id:'other'},4))
})
const {screenDetails,handoff}=require('./office-sale-role.cjs')
for(const channel of ['BASE','MERCARI','YAHOO'])test(channel+' pending threshold and gates',()=>{
 const x=setup(channel),[,o,c,a]=x
 o.facts.candidateState=c.state='PENDING'
 o.facts.pending=['SALE_PENDING']
 c.receivedAt=new Date(now-180000).toISOString()
 o.pendingSince=new Date(now-59999).toISOString()
 Object.assign(a,{phase:'WAITING',updatedAt:new Date(now).toISOString(),nextAt:now+21600000})
 assert.equal(decide(...x),'VERIFY')
 o.pendingSince=new Date(now-60000).toISOString()
 assert.equal(decide(...x),'SCREEN_CHECK')
 o.facts.waitingPayment=true
 assert.equal(decide(...x),'VERIFY')
 o.facts.waitingPayment=false
 x[4].paused=true
 assert.equal(decide(...x),'BLOCK')
})
test('Mercari waiting handoff survives retries without treating version churn as progress',t=>{
 const fs=require('node:fs'),path=require('node:path')
 const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'sale-role-'))
 t.after(()=>{for(const f of fs.readdirSync(folder))fs.unlinkSync(path.join(folder,f));fs.rmdirSync(folder);fs.rmdirSync(root)})
 const folder=path.join(root,'screen-checks')
 const x=setup('MERCARI'),[,o,c,a]=x
 o.facts.candidateState=c.state='PENDING'
 o.facts.pending=['SALE_PENDING']
 c.receivedAt=new Date(now-180000).toISOString()
 Object.assign(a,{phase:'WAITING',reason:'MERCARI_DESKTOP_IDENTIFICATION',version:'a'})
 const row=()=>({action:decide(...x),taskId:task,id,version:a.version,...screenDetails(o,c,a,now)})
 assert.equal(handoff({...row(),action:'BLOCK'},root),undefined)
 assert.ok(!fs.existsSync(folder))
 assert.equal(handoff(row(),root),'created')
 a.version='b';o.version='c'
 assert.equal(handoff(row(),root),'existing')
 assert.equal(fs.readdirSync(folder).length,1)
 const data=JSON.parse(fs.readFileSync(path.join(folder,row().screenId+'.json')))
 assert.equal(data.reason,a.reason)
 assert.equal(data.version,'a')
 o.facts.pending=['EC_VERIFICATION_PENDING'];o.facts.candidateState=c.state='DONE'
 assert.equal(handoff(row(),root),'created')
})
