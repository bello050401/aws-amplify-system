const es=require('esbuild'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{
 es.buildSync({stdin:{contents:"import {createRoot} from 'react-dom/client';import {Office} from './components/office/Office';createRoot(document.body).render(<Office/>);",resolveDir:process.cwd(),loader:'tsx'},jsx:'automatic',bundle:true,outfile:'artifacts/office-ui.js'});
 const b=await chromium.launch({channel:'chrome',headless:true});
 try{for(const width of [390,1366]){
 const p=await b.newPage({viewport:{width,height:844},hasTouch:width===390});
 p.on('pageerror',e=>console.error(e.message));
 await p.route('**/*',r=>r.request().url().includes('/api/office')?r.fulfill({json:{role:'ADMIN',modelEnabled:false,owner:'u',agents:['dev','analysis','listing'].map((id,i)=>({id,name:['開発担当','経営分析担当','出品担当'][i],avatar:'⭐',manager:'',knowledge:''})),tasks:[],messages:[]}}):r.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0">'}));
 await p.goto('https://local/inventory/messages');await p.addStyleTag({path:'artifacts/office-ui.css'});await p.addScriptTag({path:'artifacts/office-ui.js'});
 await p.getByText('オフィス開室中').first().waitFor({timeout:3000});
 console.log(width,await p.locator('button').allTextContents().then(a=>a.slice(0,10)),await p.evaluate(()=>document.body.scrollWidth));assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
 const button=p.getByRole('button',{name:/出品担当/}).first();if(width===390)await button.tap({timeout:2000});else await button.click({timeout:2000});console.log(await p.locator('textarea:visible').count());await p.close()
 }}finally{await b.close()}
})()