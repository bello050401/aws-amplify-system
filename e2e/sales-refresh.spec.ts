import {test,expect} from '@playwright/test';
const token='e2e-local-test-token-not-a-real-secret-32c';
for(const width of [390,1440])test(`manual refresh completes and keeps totals on failure ${width}`,async({page,baseURL},info)=>{
 await page.context().addCookies([{name:'__inv_e2e_role',value:'ADMIN:'+token,url:baseURL!}]);
 await page.setViewportSize({width,height:900});
 let posts=0,polls=0,fail=false;
 const runId='2026-12-06T12:00:00.000Z';
 await page.route('**/api/inventory/sales-refresh*',async route=>{
  if(route.request().method()==='POST')posts++;else polls++;
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({runId,state:fail?'failed':polls>0?'success':'pending'})});
 });
 await page.goto('/inventory/sales');
 await page.getByRole('button',{name:'再集計',exact:true}).click();
 await expect(page.getByRole('button',{name:'集計中',exact:true})).toBeDisabled();
 await expect(page.getByText('売上高',{exact:true}).first()).toBeVisible();
 await expect(page.getByText('再集計が完了しました。',{exact:true})).toBeVisible({timeout:15000});
 expect(posts).toBe(1);expect(polls).toBe(1);
 await page.screenshot({path:info.outputPath(`recalculated-${width}.png`),fullPage:true});
 fail=true;
 await page.getByRole('button',{name:'再集計',exact:true}).click();
 await expect(page.getByRole('alert').filter({hasText:'再集計に失敗しました。'})).toBeVisible();
 await expect(page.getByText('売上高',{exact:true}).first()).toBeVisible();
 await expect(page.getByRole('button',{name:'再集計',exact:true})).toBeEnabled();
});
for(const width of [390,1440])test(`sales refresh page preserves KPIs and independent purchase/goals ${width}`,async({page,baseURL},info)=>{
 await page.context().addCookies([{name:'__inv_e2e_role',value:'ADMIN:'+token,url:baseURL!}]);
 await page.setViewportSize({width,height:900});
 await page.goto('/inventory/sales');
 await expect(page.getByRole('heading',{name:'経営分析',level:1,exact:true})).toBeVisible();
 await expect(page.getByText('売上高',{exact:true}).first()).toBeVisible();
 await expect(page.getByText('直近1年の推移',{exact:true})).toBeVisible();
 await expect(page.getByRole('region',{name:'日別仕入原価',exact:true})).toBeVisible();
 await expect(page.getByRole('region',{name:'今月の目標設定',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'数量帯を詳しく',exact:true})).toHaveCount(0);
 await expect(page.locator('.analysis-summary')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'売却管理',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:/請求書.*発行/})).toBeVisible();
 await page.screenshot({path:info.outputPath(`sales-${width}.png`),fullPage:true});
});


test('monthly goal inputs calculate remaining field without a business write',async({page,baseURL})=>{
 await page.context().addCookies([{name:'__inv_e2e_role',value:'ADMIN:'+token,url:baseURL!}]);
 await page.goto('/inventory/sales');
 const goals=page.getByRole('region',{name:'今月の目標設定'});
 await expect(goals.getByLabel('目標月商',{exact:true})).toBeEnabled();
 await goals.getByLabel('目標月商',{exact:true}).fill('1,000,000');
 await goals.getByLabel('原価率',{exact:true}).fill('40');
 await goals.getByLabel('在庫回転月数（原価基準）',{exact:true}).fill('3');
 await expect(goals.locator('output')).toContainText('1,200,000');
 await goals.getByLabel('自動計算する項目',{exact:true}).selectOption('sales');
 await expect(goals.locator('output')).toContainText('1,000,000');
 await goals.getByLabel('原価率',{exact:true}).fill('0');
 await expect(goals.getByText('0で割るため算出できません。自動計算する項目か入力値を変更してください。')).toBeVisible();
 await expect(goals.getByRole('button',{name:'この月の目標を保存'})).toBeDisabled();
});
