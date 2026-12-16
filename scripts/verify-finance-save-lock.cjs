/* eslint-disable @typescript-eslint/no-var-requires -- Standalone Node CommonJS browser harness. */
const assert=require('node:assert/strict');
const http=require('node:http');
const path=require('node:path');
const {build}=require('esbuild');
const {chromium,expect}=require('@playwright/test');
const version='11111111-1111-4111-8111-111111111111';
// Synthetic only; never reads or writes the finance storage service.
const snapshot={schemaVersion:1,asOf:'2026-12-16',source:{label:'合成取込検証',url:'https://accounting.moneyforward.com/home',observedAt:'2026-12-16T12:00:00+09:00',syncedAt:null},bankAccounts:[{id:'qa',label:'合成口座',balance:10}],bankMonthEnds:[],ledger:null};
const saved={owner:'qa-admin',version,record:{version,snapshot,importedAt:'2026-12-16T12:01:00+09:00',importedBy:'qa-admin'}};
(async()=>{
 const root=path.resolve(__dirname,'..');
 const bundle=await build({stdin:{contents:"import React from 'react';import {createRoot} from 'react-dom/client';import {FinanceDashboard} from './app/inventory/(protected)/management/finance/FinanceDashboard';createRoot(document.getElementById('root')!).render(<FinanceDashboard initial={{version:null,record:null}}/>);",resolveDir:root,sourcefile:'finance-save-harness.tsx',loader:'tsx'},bundle:true,platform:'browser',jsx:'automatic',write:false,alias:{'@':root},define:{'process.env.NODE_ENV':'"production"'}});
 const server=http.createServer((req,res)=>{if(req.url==='/bundle.js'){res.setHeader('Content-Type','application/javascript');res.end(bundle.outputFiles[0].contents);}else{res.setHeader('Content-Type','text/html');res.end('<!doctype html><html lang="ja"><meta charset="utf-8"><div id="root"></div><script src="/bundle.js"></script></html>');}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true});
 try{
  const context=await browser.newContext();
  const page=await context.newPage();let mode='truncated',posts=0;
  await page.route('**/api/inventory/finance',async route=>{
   if(route.request().method()==='GET')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(saved)});
   posts++;
   if(mode==='truncated')return route.fulfill({status:200,contentType:'application/json',body:'{"version":'});
   if(mode==='html502')return route.fulfill({status:502,contentType:'text/html',body:'<html>Bad gateway</html>'});
   if(mode==='network')return route.abort('failed');
   return route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({error:'VERSION_CONFLICT',message:'最新の内容を再取得してください。'})});
  });
  await page.goto(base,{waitUntil:'domcontentloaded',timeout:30000});
  const reload=page.getByRole('button',{name:'保存済みの内容を再取得',exact:true});
  await reload.click();await page.getByText('合成口座',{exact:true}).waitFor();
  await page.getByLabel('会計スナップショットJSON').setInputFiles({name:'synthetic-finance.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(snapshot))});
  const save=page.getByRole('button',{name:'確認した内容を保存',exact:true});
  for(const failure of ['truncated','html502','network']){
   mode=failure;const before=posts;await expect(save).toBeEnabled();await save.click();
   await expect(page.getByRole('status')).toContainText('保存結果を確認できません');await expect(save).toBeDisabled();assert.equal(posts,before+1);
   await reload.click();await expect(page.getByRole('status')).toContainText('再取得しました');await expect(save).toBeEnabled();
  }
  mode='conflict';await save.click();await expect(page.getByRole('status')).toContainText('最新の内容を再取得');await expect(save).toBeEnabled();
  console.log('PASS finance save lock: truncated success, HTML502 and network failure block retry until GET readback; definite409 unlocks');
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e);process.exitCode=1;});
