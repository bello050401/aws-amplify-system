import {test,expect} from '@playwright/test';

test('normal desktop sales route shows unpaid subtotal independently of selected month',async({page,baseURL},info)=>{
  await page.context().addCookies([{name:'__inv_e2e_role',value:'ADMIN:e2e-local-test-token-not-a-real-secret-32c',url:baseURL!}]);
  await page.setViewportSize({width:1440,height:1000});
  for(const query of ['', '?y=2025&m=1']){
    await page.goto('/inventory/sales'+query);
    const panel=page.getByRole('region',{name:'未入金合計',exact:true});
    await expect(panel).toBeVisible();
    await expect(page.getByText('送料（参考・原価には含みません）')).toHaveCount(0);
    if(query) await expect(panel).not.toContainText('【');
    else await expect(panel).toContainText('¥162,232【¥2,569,252】');
    await expect(panel).toContainText('¥162,232');
    await expect(panel).toContainText('登録済み価格の小計');
    await expect(panel).toContainText('価格未登録 1件（合計未確定）');
    await expect(panel).toContainText('入金待ち・全期間');
  }
  await page.screenshot({path:info.outputPath('desktop-pending-payment.png'),fullPage:true});
});
