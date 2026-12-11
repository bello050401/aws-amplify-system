// Exercises the actual Expo/React Native Web staff entry, not a rendered markup stub.
const {chromium}=require('../../node_modules/@playwright/test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const origin=process.env.BELLO_NATIVE_QA_ORIGIN||'http://localhost:43211';
const out=path.resolve(__dirname,'../../artifacts/workflow-comparison/native');
fs.mkdirSync(out,{recursive:true});
(async()=>{
  const browser=await chromium.launch();
  const results=[];
  try {
    for(const width of [320,390]) {
      const page=await browser.newPage({viewport:{width,height:844}});
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      await page.route(origin+'/?workflow-comparison=1',async route=>{
        const response=await route.fetch();
        await route.fulfill({response,body:(await response.text()).replace('/index.ts.bundle','/analysis-preview.ts.bundle')});
      });
      await page.goto(origin+'/?workflow-comparison=1');
      await page.getByRole('tab',{name:'売上',exact:true}).click();
      await page.getByRole('tab',{name:'在庫金額',exact:true}).click();
      const amount=page.getByLabel('作業状況別の在庫金額の比較',{exact:true});
      await amount.getByText('合計の増減 +¥63,000',{exact:true}).waitFor();
      await page.getByRole('button',{name:'作業状況別の数量を見る',exact:true}).click();
      const quantity=page.getByLabel('作業状況別の在庫数量の比較',{exact:true});
      await quantity.getByText('カテゴリ別と同じ 2026/10/31 の記録です。増減は現在−過去、ptは構成比の差です。',{exact:true}).waitFor();
      assert.match(await amount.innerText(),/¥46,000/);
      assert.match(await amount.innerText(),/¥109,000/);
      assert.match(await quantity.innerText(),/合計の増減 \+9点/);
      assert.match(await amount.innerText(),/撮影待ち[\s\S]*\+¥20,000/);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      for(const panel of [amount,quantity]) {
        assert.equal(await panel.evaluate(el=>el.getBoundingClientRect().right<=innerWidth&&el.scrollWidth<=el.clientWidth),true);
      }
      await amount.evaluate(el=>el.scrollIntoView({block:'start'}));
      await page.screenshot({path:path.join(out,`amount-${width}.png`)});
      await quantity.evaluate(el=>el.scrollIntoView({block:'start'}));
      await page.screenshot({path:path.join(out,`quantity-${width}.png`)});
      await page.getByRole('button',{name:'現在のみ',exact:true}).click();
      await amount.waitFor({state:'detached'});
      assert.equal(await page.getByText('合計の増減 +¥63,000',{exact:true}).count(),0);
      await page.getByRole('button',{name:'4週間前',exact:true}).click();
      await page.getByText(/2026\/10\/17：過去の集計を取得できませんでした。/).first().waitFor();
      assert.equal(await page.getByLabel('作業状況別の在庫金額の比較',{exact:true}).count(),0);
      await page.getByRole('button',{name:'3週間前',exact:true}).click();
      await page.getByText(/2026\/10\/24：この日の在庫データはありません。/).first().waitFor();
      await page.getByRole('button',{name:'2026/10/31',exact:true}).click();
      await amount.getByText('合計の増減 +¥63,000',{exact:true}).waitFor();
      assert.deepEqual(errors,[]);
      results.push({width,actualStaffEntry:true,amountDelta:63000,quantityDelta:9,currentOnly:true,error:true,missing:true,restored:true,noOverflow:true,pageErrors:errors});
      await page.close();
    }
    fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(results,null,2));
    console.log(JSON.stringify(results));
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
