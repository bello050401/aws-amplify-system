const assert=require('node:assert/strict')
exports.submit=async(api)=>{
 const {chromium}=require('playwright')
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
  let submitted
  await page.route('**/*',async r=>{
   const q=r.request()
   if(!q.url().includes('/api/office'))return r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><div class="inventory-desktop"><div id="shell" style="height:100vh;display:flex;flex-direction:column;overflow:hidden"></div></div>'})
   const data=q.method()==='POST'?await api.POST(new Request('https://local/api/office',{method:'POST',headers:{origin:'https://local',host:'local','content-type':'application/json'},body:q.postData()})):await api.GET()
   const json=await data.json()
   if(q.method()==='POST')submitted=json
   return r.fulfill({status:data.status,json})
  })
  await page.goto('https://local/inventory/messages')
  await page.addStyleTag({path:'artifacts/office-ui.css'})
  await page.addScriptTag({path:'artifacts/office-ui.js'})
  await page.locator('.office-room').getByRole('button',{name:'開発担当に依頼する'}).tap()
  const f=page.locator('.office-composer.addressed')
  await f.locator('textarea').fill('Only add office-proof.cjs exporting sum(a,b) and office-proof.test.cjs testing it via node:test. Run node --check office-proof.cjs and node --test office-proof.test.cjs. No other changes.')
  await f.screenshot({path:'artifacts/submission390.png'})
  await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'),f.getByRole('button',{name:/開発担当に依頼する/}).tap()])
  assert(submitted.ok)
  return submitted
 }finally{await browser.close()}
}
exports.run=async(job,d)=>{
 const {execute}=await import('../../scripts/office-device.mjs')
 const timer=setInterval(()=>d.send({attempt:job.attempt}),25000)
 try{
  const out=await execute(job,new AbortController().signal)
  assert.match(out,/diff --git/)
  const cwd=require('node:path').join(process.env.LOCALAPPDATA,'BELLO','office-device',job.id)
  const run=(...args)=>require('node:child_process').execFileSync(process.execPath,args,{cwd,encoding:'utf8'})
  run('--check','office-proof.cjs')
  const tests=run('--test','office-proof.test.cjs')
  console.log(job.id,tests.slice(-170))
  return out+'\n'+tests
 }finally{clearInterval(timer)}
}