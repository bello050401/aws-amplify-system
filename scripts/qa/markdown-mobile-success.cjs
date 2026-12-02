const {chromium}=require('@playwright/test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
(async()=>{const browser=await chromium.launch({headless:true});try{
 fs.mkdirSync('artifacts/markdown-mobile',{recursive:true});
 const page=await browser.newPage({viewport:{width:390,height:844}});
 for(const width of [320,390]){
  await page.setViewportSize({width,height:844});await page.goto('http://localhost:43164/?preview=1&markdown-test=1&markdown-result=success');await page.getByRole('button',{name:'値下げ',exact:true}).click();
  await page.getByRole('checkbox',{name:'BELLO-1を選択'}).waitFor();assert.equal(await page.getByRole('textbox',{name:'BELLO-1の変更販売価格（円）'}).inputValue(),'');assert.equal(await page.getByRole('checkbox',{name:'BELLO-4を選択'}).isDisabled(),true);
  await page.getByRole('checkbox',{name:'BELLO-1を選択'}).click();await page.getByRole('textbox',{name:'一括値下げ量'}).fill('1000');await page.getByRole('button',{name:'円引きを適用',exact:true}).click();assert.equal(await page.getByRole('textbox',{name:'BELLO-1の変更販売価格（円）'}).inputValue(),'19000');assert.equal(await page.getByRole('textbox',{name:'BELLO-2の変更販売価格（円）'}).inputValue(),'');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:`artifacts/markdown-mobile/${width}-list.png`,fullPage:true});
  await page.getByRole('button',{name:'変更内容を確認する'}).click();await page.getByText('20,000円 → 19,000円',{exact:true}).waitFor();await page.getByText('22,000円 → 21,000円',{exact:true}).waitFor();await page.getByText('23,000円 → 22,000円',{exact:true}).waitFor();await page.screenshot({path:`artifacts/markdown-mobile/${width}-confirm.png`,fullPage:true});
  assert.equal(await page.getByRole('button',{name:'1件の価格変更を実行'}).isDisabled(),true);await page.getByRole('checkbox',{name:'Yahoo利用規約とガイドラインに同意して更新する'}).click();await page.getByRole('button',{name:'1件の価格変更を実行'}).click();await page.getByText(/受付済み・受付 fixture/).waitFor();await page.getByRole('button',{name:'ホームへ戻る'}).click();await page.getByRole('button',{name:'値下げ',exact:true}).click();await page.getByText(/受付済み・受付 fixture/).waitFor();await page.getByRole('button',{name:'この処理の結果を更新'}).click();await page.getByText('ヤフオク：成功',{exact:true}).waitFor();await page.getByText('BASE：成功',{exact:true}).waitFor();await page.getByText('メルカリShops：成功',{exact:true}).waitFor();await page.screenshot({path:`artifacts/markdown-mobile/${width}-results.png`,fullPage:true});
 }
 console.log('PASS mobile markdown: 320/390px, empty defaults, eligibility, selected-only bulk, channel differences, confirm, queue, return-to-history and distinct outcomes');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
