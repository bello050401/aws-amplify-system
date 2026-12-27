const es=require('esbuild'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{
 es.buildSync({stdin:{contents:"import {createRoot} from 'react-dom/client';import {Office} from './components/office/Office';createRoot(document.body).render(<Office/>);",resolveDir:process.cwd(),loader:'tsx'},jsx:'automatic',bundle:true,outfile:'artifacts/office-ui.js'});
 const b=await chromium.launch({channel:'chrome',headless:true});
 try{for(const width of [390,1366]){
 const p=await b.newPage({viewport:{width,height:844},hasTouch:width===390});
 p.on('pageerror',e=>console.error(e.message));
 await p.route('**/*',r=>r.request().url().includes('/api/office')?r.fulfill({json:{role:'ADMIN',modelEnabled:false,owner:'u',agents:['dev','analysis','listing'].map((id,i)=>({id,name:['開発担当','経営分析担当','出品担当'][i],avatar:'⭐',manager:'',knowledge:''})),tasks:[{id:'a',agent:'dev',text:'確認',at:new Date().toISOString(),status:'running',events:[]}],messages:[]}}):r.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0">'}));
 await p.goto('https://local/inventory/messages');await p.addStyleTag({path:'artifacts/office-ui.css'});await p.addScriptTag({path:'artifacts/office-ui.js'});
 await p.getByText('オフィス開室中').first().waitFor({timeout:3000});
 console.log(width,await p.locator('button').allTextContents().then(a=>a.slice(0,10)),await p.evaluate(()=>document.body.scrollWidth));assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
 const motions=()=>p.locator('.office-room').evaluate(el=>el.getAnimations({subtree:true}).map(a=>a.animationName));
 const names=await motions();for(const name of ['studio-key','studio-chat','studio-talk','studio-nod'])assert(names.includes(name),name);
 assert.equal(names.filter(n=>n==='studio-key').length,2);
 await p.locator('.office-room').screenshot({path:'artifacts/simple'+width+'.png'});
 await p.emulateMedia({reducedMotion:'reduce'});assert.equal((await motions()).length,0);
 for(const name of ['開発担当','出品担当']){
 const button=p.locator('.office-room').getByRole('button',{name:name+'に依頼する',exact:true});
 if(width===390)await button.tap({timeout:3000});else await button.click({timeout:3000});
 const form=p.locator('.office-composer.addressed'),input=form.locator('textarea');
 await input.waitFor({state:'visible',timeout:2000});
 assert.equal(await button.getAttribute('aria-pressed'),'true');
 assert.ok((await form.locator('h2').innerText()).includes(name+'に仕事を依頼する'));
 assert.ok((await form.innerText()).includes(name+'に依頼する'));
 assert.ok((await form.boundingBox()).y>=(await p.locator('.office-room').boundingBox()).y);
 if(name==='開発担当')await input.fill('下書き');else assert.equal(await input.inputValue(),'下書き');
 }await p.close()
 }}finally{await b.close()}
})()