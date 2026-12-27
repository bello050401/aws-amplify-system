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
 await p.route('**/*',r=>r.request().url().includes('/api/office')?r.fulfill({json:{role:'ADMIN',choices:[],modelEnabled:false,owner:'u',agents:['dev','analysis','listing','specialist-a','specialist-b','specialist-c','specialist-aaa8fcf609054e3d'].map((id,i)=>({id,name:['はたらくま君（開発担当）','めがね君（経営分析担当）','出品・価格管理担当','売却処理担当','仕入れ担当','在庫管理担当','広告管理担当'][i],connection:{name:i===2?'市川':'大原',state:'接続中'},avatar:'⭐',manager:'',knowledge:''})),tasks:[{id:'ads',actor:'u',agent:'specialist-aaa8fcf609054e3d',text:'【広告分析レポート】日次',at:new Date().toISOString(),updatedAt:new Date().toISOString(),status:'completed',result:'無料CTR 1.13%',events:[]},{id:'a',agent:'dev',text:'確認',at:new Date().toISOString(),status:'running',events:[]}],messages:[]}}):r.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0"><div class="inventory-desktop" style="min-width:1440px"><nav aria-label="PC版主要ナビゲーション"></nav><div id="shell" style="height:100vh;display:flex;flex-direction:column;overflow:hidden"></div>'}));
 await p.goto('https://local/inventory/messages');await p.addStyleTag({path:'artifacts/office-ui.css'});await p.addScriptTag({path:'artifacts/office-ui.js'});
 await p.getByText('オフィス開室中').first().waitFor({timeout:3000});

 await p.locator('.desk-zone').filter({hasText:'広告管理部門'}).locator('button').first().click({timeout:3500})
 await p.locator('#ad-report').waitFor({timeout:2500});assert.match(await p.locator('#ad-report').innerText(),/無料CTR 1.13%/)
 await p.waitForFunction(()=>document.querySelector('#ad-report').getBoundingClientRect().top<innerHeight-80,null,{timeout:2500});const rect=await p.locator('#ad-report').boundingBox();assert(rect.y<p.viewportSize().height&&rect.x+rect.width<=width+1,JSON.stringify(rect));console.log('report visible',width);await p.close()
 }}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
