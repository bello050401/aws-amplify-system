import {test,expect} from '@playwright/test';
test('sales trend extends by whole years without changing selected month',async({page,baseURL})=>{
  await page.context().addCookies([{name:'__inv_e2e_role',value:'ADMIN:e2e-local-test-token-not-a-real-secret-32c',url:baseURL!}]);
  await page.goto('/inventory/sales?y=2025&m=3');
  const chart=page.getByRole('region',{name:'売上推移の期間'});
  for(const [choice,count] of [['',12],['24ヶ月',24],['36ヶ月',36],['さらに1年',48],['さらに1年',60],['1年短く',48],['12ヶ月',12],['36ヶ月',36]] as const){
    if(choice)await chart.getByRole('button',{name:choice,exact:true}).click();
    await expect(chart.getByRole('heading')).toHaveText('直近'+count+'ヶ月の推移',{timeout:15000});
    await expect(chart.locator('svg rect[role=button]')).toHaveCount(count);
    await expect(chart).toContainText((2025-count/12)+'年4月 ～ 2025年3月');
    if(count===60)await expect(chart.getByText('さらに1年')).toHaveCount(0);
    await expect(page).toHaveURL(/y=2025&m=3/);
  }
});
