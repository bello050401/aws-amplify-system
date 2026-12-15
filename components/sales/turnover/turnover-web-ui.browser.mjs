import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

test('browser opens stopping decisions, keeps scenario inputs local and preserves monthly actuals',{timeout:60000},async()=>{
  const project=fileURLToPath(new URL('../../../',import.meta.url));
  const entry=await build({stdin:{contents:"import React from 'react';import {createRoot} from 'react-dom/client';import {TurnoverPanel} from './components/sales/turnover/TurnoverPanel.tsx';createRoot(document.getElementById('app')).render(React.createElement(TurnoverPanel));",resolveDir:project},
    bundle:true,format:'esm',write:false,jsx:'automatic',loader:{'.css':'empty'}});
  const worker=await build({entryPoints:[fileURLToPath(new URL('./turnover-runner.js',import.meta.url))],bundle:true,format:'esm',write:false});
  const dataset={asOf:'2026-04-01',records:[
    {id:'sale',name:'成約椅子',category:'椅子',brand:'BELLO',quantity:2,status:'sold',purchaseDate:'2026-01-01',purchaseCost:1000,saleStartDate:'2026-02-01',saleEndDate:'2026-02-11',salePrice:3000,channel:'retail'},
    {id:'stock',name:'現在の照明',category:'照明',brand:'Fixture',quantity:1,status:'stock',purchaseDate:'2026-03-01',purchaseCost:5000,saleStartDate:'2026-03-02',currentPrice:10000},
    {id:'missing',name:'原価未登録の椅子',category:'椅子',quantity:1,status:'stock',purchaseDate:'2026-03-01',saleStartDate:'2026-03-02'},
  ],settingsEvidence:{values:{}}};
  let saves=0;
  const server=createServer((request,response)=>{
    const path=request.url;
    if(path==='/app.js'||path==='/turnover-runner.js') {response.setHeader('Content-Type','text/javascript');response.end(path==='/app.js'?entry.outputFiles[0].text:worker.outputFiles[0].text);return;}
    if(path==='/api/inventory/turnover/data'||path==='/api/inventory/turnover/settings') {
      if(request.method==='PUT') saves++;
      response.setHeader('Content-Type','application/json');response.end(JSON.stringify(path.endsWith('/data')?dataset:{revision:'1',overrides:{}}));return;
    }
    response.setHeader('Content-Type','text/html;charset=utf-8');
    response.end('<!doctype html><html lang="ja"><meta charset="utf-8"><style>'+readFileSync(new URL('./turnover.css',import.meta.url),'utf8')+'</style><div id="app"></div><script type="module" src="/app.js"></script></html>');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({headless:true});
  try {
    const page=await browser.newPage({viewport:{width:1440,height:1000}});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto('http://127.0.0.1:'+server.address().port);
    await page.locator('#stopping-results').getByRole('heading',{name:'小売で何か月待ってから、業販に切り替えるか'}).waitFor();
    assert.equal(await page.getByRole('button',{name:'小売を待つ期限',exact:true}).getAttribute('aria-pressed'),'true');
    const shared=page.locator('form[data-decision-id="*"]');
    await shared.locator('[name="monthlyMaintenance"]').fill('0');
    await shared.locator('[name="retailShipping"]').fill('1500');
    await shared.locator('[name="retailFeeRate"]').fill('10');
    await shared.getByRole('button',{name:'共通の仮定で再計算'}).click();
    await page.waitForFunction(()=>document.querySelector('#notice')?.textContent==='');
    assert.equal(await shared.locator('[name="retailShipping"]').inputValue(),'1500');
    assert.equal(saves,0,'scenario calculations must not save settings');
    await page.getByRole('button',{name:'商品ごとの判断',exact:true}).click();
    await page.locator('#inv-search').fill('現在の照明');
    const card=page.locator('#stock-results .decision-card');
    await card.waitFor();
    assert.equal(await card.count(),1);
    assert.match(await card.innerText(),/判断材料を補う/);
    assert.equal(await card.locator('details').getAttribute('open'),null);
    await card.locator('summary').click();
    assert.equal(await card.locator('[name="retailShipping"]').inputValue(),'1500');
    await card.locator('summary').click();
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'closed cards should fit a phone');
    if(process.env.TURNOVER_UI_SCREENSHOT) await page.screenshot({path:process.env.TURNOVER_UI_SCREENSHOT,fullPage:true});
    await page.setViewportSize({width:1440,height:1000});
    await page.getByRole('button',{name:'販売期間',exact:true}).click();
    await page.locator('#period-results').getByRole('heading',{name:'月別の平均・中央値と実際の仕入額'}).waitFor();
    assert.equal(await page.getByRole('button',{name:'販売期間',exact:true}).getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('#turnover-history').isVisible(),false);
    assert.ok((await page.locator('#period-results').innerText()).includes('2,000円'));
    await page.locator('#period-cat').selectOption('照明');
    assert.ok(!(await page.locator('#period-results').innerText()).includes('2,000円'));
    assert.ok((await page.locator('#period-results').innerText()).includes('5,000円'));
    await page.getByRole('button',{name:'カテゴリー実績',exact:true}).click();
    assert.equal(await page.locator('#turnover-history').isVisible(),true);
    assert.equal(await page.locator('#turnover-period').isVisible(),false);
    assert.ok(!(await page.locator('#category-analysis').innerText()).includes('比較案'));
    await page.getByRole('button',{name:'商品ごとの判断',exact:true}).click();
    await page.locator('#inv-search').fill('原価未登録');
    assert.ok((await page.locator('#stock-results').innerText()).includes('原価未登録の椅子'));
    assert.ok(!(await page.locator('#stock-results').innerText()).includes('期待収益'));
    await page.getByRole('button',{name:'検証・データ',exact:true}).click();
    await page.getByRole('heading',{name:'使用した自社実績',exact:true}).waitFor();
    await page.getByRole('button',{name:'試算条件を変更',exact:true}).click();
    await page.getByRole('button',{name:'条件を保存して再計算',exact:true}).click();
    await page.locator('#settings-status').filter({hasText:'保存しました'}).waitFor();
    assert.equal(saves,1);assert.deepEqual(errors,[]);
    assert.equal(await page.getByRole('button',{name:/運用比較|経営比較/}).count(),0);
  } finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
});
