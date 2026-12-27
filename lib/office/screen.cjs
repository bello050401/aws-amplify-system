(async()=>{
 const es=await import('esbuild'),assert=(await import('node:assert/strict')).default,{chromium}=await import('playwright');
 es.buildSync({stdin:{contents:"import {createRoot} from 'react-dom/client';import {Office} from './components/office/Office';createRoot(document.getElementById('shell')).render(<Office/>);",resolveDir:process.cwd(),loader:'tsx'},jsx:'automatic',bundle:true,outfile:'artifacts/office-ui.js'});
 const fs=require('node:fs'),postcss=require('postcss');
 const input=fs.readFileSync('components/office/office.css','utf8');
 const compile=async (from,cssText=input)=>(await postcss([require('../../scripts/inventory-desktop-css.cjs')()]).process(cssText,{from})).css;
 const css=await compile('components/office/office.css');
 assert(!css.includes('html:not(:has(.inventory-desktop))'));
 assert((await compile('components/inventory/other.css','@media(max-width:900px){.other{display:none}}')).includes('html:not(:has(.inventory-desktop))'));
 fs.writeFileSync('artifacts/office-ui.css',css);
 const b=await chromium.launch({channel:'chrome',headless:true});
 try{for(const width of [320,375,390,430,1366,1909]){
 const p=await b.newPage({viewport:{width,height:width===320?480:width===375?548:width===430?730:width===390?640:844},hasTouch:width<=430});
 p.on('pageerror',e=>console.error(e.message));
 await p.route('**/*',r=>r.request().url().includes('/api/office')?r.fulfill({json:{role:'ADMIN',choices:[],modelEnabled:false,owner:'u',agents:['dev','analysis','listing','specialist-a','specialist-b','specialist-c'].map((id,i)=>({id,name:['はたらくま君（開発担当）','めがね君（経営分析担当）','出品・価格管理担当','売却処理担当','仕入れ担当','在庫管理担当'][i],connection:{name:i===2?'市川':'大原',state:'接続中'},avatar:'⭐',manager:'',knowledge:''})),tasks:[{id:'a',agent:'dev',text:'確認',at:new Date().toISOString(),status:'running',events:[]}],messages:[]}}):r.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0"><div class="inventory-desktop" style="min-width:1440px"><nav aria-label="PC版主要ナビゲーション"></nav><div id="shell" style="height:100vh;display:flex;flex-direction:column;overflow:hidden"></div>'}));
 await p.goto('https://local/inventory/messages');await p.addStyleTag({path:'artifacts/office-ui.css'});await p.addScriptTag({path:'artifacts/office-ui.js'});
 await p.getByText('オフィス開室中').first().waitFor({timeout:3000});
 console.log(width,await p.locator('button').allTextContents().then(a=>a.slice(0,10)),await p.evaluate(()=>document.body.scrollWidth));if(width<=900){assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));assert(await p.locator('.office-home-link').isVisible());assert(!(await p.locator('nav[aria-label="PC版主要ナビゲーション"]').isVisible()))}
 assert.equal(await p.locator('.office-composer').count(),0);
 if(width>430){
 await p.locator('.office-agent-link').first().click({timeout:2000});
 await p.locator('.manual-link').click({timeout:2000});
 assert.equal(await p.locator('dialog[open] h2').innerText(),'はたらくま君（開発担当）のマニュアル');
 await p.locator('dialog[open] textarea').fill('送信前に確認');
 await p.locator('dialog[open] button').first().click();
 await p.getByRole('button',{name:'部屋に投稿する'}).click({timeout:2000});
 assert.equal(await p.getByRole('button',{name:'相談する',exact:true}).count(),0);
 }
 if(width<=430){
 const metrics=await p.evaluate(()=>({bottom:Math.max(...Array.from(document.querySelectorAll('.office-seat'),e=>e.getBoundingClientRect().bottom)),list:document.querySelector('.office-sidebar').getBoundingClientRect().top,height:innerHeight}));
 console.log(metrics);await p.screenshot({path:'artifacts/first'+width+'.png'});
 assert(metrics.bottom<=metrics.height&&metrics.list>metrics.bottom);
 }
 const motions=()=>p.locator('.office-room').evaluate(el=>el.getAnimations({subtree:true}).map(a=>a.animationName));
 assert.equal(await p.locator('.office-room .device-tag').count(),6);assert.deepEqual(await p.locator(".desk-zone h3").allTextContents(),["開発部門","経営部門","販売管理部門"]);assert.deepEqual(await p.locator(".office-seat .office-duty").allTextContents(),["機能追加・不具合修正","売上・利益・資金の分析","出品原稿・価格の提案","受注・入金・出品停止の確認","仕入れ候補・落札原価の確認","ZAICOとの在庫照合"]);if(width>430)assert(await p.locator(".office-seat .office-duty").evaluateAll(nodes=>nodes.every(n=>n.offsetHeight>0&&n.scrollWidth<=n.clientWidth+1)));const names=await motions();for(const name of ['studio-key','studio-chat','studio-talk','studio-nod'])assert(names.includes(name),name);
 assert.equal(names.filter(n=>n==='studio-key').length,2);
 await p.locator('.office-room').screenshot({path:'artifacts/simple'+width+'.png'});
 await p.emulateMedia({reducedMotion:'reduce'});assert.equal((await motions()).length,0);
 for(const name of ['はたらくま君（開発担当）','出品・価格管理担当']){
 const button=p.locator('.office-room').getByRole('button',{name:name+'に依頼する',exact:true});
 if(width<=430)await button.tap({timeout:3000});else await button.click({timeout:3000});
 const form=p.locator('.office-composer.addressed'),input=form.locator('textarea');
 await input.waitFor({state:'visible',timeout:2000});
 assert.equal(await button.getAttribute('aria-pressed'),'true');
 assert.ok((await form.locator('h2').innerText()).includes(name));
 assert.ok((await form.innerText()).includes(name+'に依頼する'));
 assert.ok((await form.boundingBox()).y>=(await p.locator('.office-room').boundingBox()).y);
 if(name==='はたらくま君（開発担当）'){
 assert.equal(await form.getByRole('button',{name:'相談する',exact:true}).count(),0);
 const sent=[]
 await p.route('**/api/office',r=>{if(r.request().method()!=='POST')return r.fallback();sent.push(r.request().postDataJSON());return r.fulfill({json:{ok:true}})})
 const long='あ'.repeat(23999)+'🪑'+'い'.repeat(12000)
 await input.fill(long)
 await form.locator('button[type=submit],button:not([type])').last().click({timeout:3000})
 await p.waitForFunction(()=>document.querySelector('.office-composer textarea').value==='',null,{timeout:3000})
 assert.equal(sent.at(-1).action,'task')
 assert.equal(sent.filter(x=>x.action==='documentPart').map(x=>x.part).join(''),long)
 await input.fill('下書き');
 }else assert.equal(await input.inputValue(),'下書き');
 }
 if(width>430){
  const toggle=p.locator('.task-toggle');
 assert.equal(await toggle.getAttribute('aria-expanded'),'false');
 await toggle.click();assert(await p.locator('.office-task-list').isVisible());
 await toggle.click();assert.equal(await p.locator('.office-task-list').count(),0);
 await p.locator('.office-filter').first().click();
 const office=p.locator('.office-app');
  await p.mouse.move(width/2,200);
  await p.mouse.wheel(0,5000);
  await p.waitForFunction(()=>{const el=document.querySelector('.office-app');return el.scrollTop>0&&el.scrollTop+el.clientHeight>=el.scrollHeight-1},null,{timeout:2500});
  assert.ok((await p.locator('.office-task-list').boundingBox()).y<844);
  await p.mouse.wheel(0,-5000);
  await p.waitForFunction(()=>document.querySelector('.office-app').scrollTop===0,null,{timeout:2500});
  assert.ok(await office.isVisible());
 }
 const panel=p.locator('.office-health');
 await panel.locator('summary').click({timeout:3000});
 assert.equal(await panel.locator('article').count(),6);
 const refresh=panel.getByRole('button',{name:'接続と履歴を再確認'});
 await p.route('**/api/office',r=>r.fulfill({status:503,json:{error:'一時停止テスト'}}),{times:1});
 await refresh.click({timeout:2500});
 await panel.getByText(/通信失敗/).waitFor({timeout:2500});
 await refresh.click({timeout:2500});
 await panel.getByText(/最終取得/).waitFor({timeout:2500});
 assert.equal(await p.getByText(/一時停止テスト/).count(),0);
 await p.close()
 }}finally{await b.close()}
})()