import {test,expect} from '@playwright/test';
test('sales trend fits viewport and groups monthly values into calendar quarters',async({page,baseURL})=>{
  await page.context().addCookies([{name:'__inv_e2e_role',value:'ADMIN:e2e-local-test-token-not-a-real-secret-32c',url:baseURL!}]);
  await page.goto('/inventory/sales?y=2025&m=3');
  const chart=page.getByRole('region',{name:'売上推移の期間'});
  const years=chart.getByRole('combobox',{name:'表示期間'});
  const unit=chart.getByRole('combobox',{name:'集計単位'});
  await expect(years.locator('option')).toHaveText(['1年','2年','3年','4年','5年']);
  const points=chart.locator('svg rect[role=button]');
  for(const y of [1,2,5,3,1]){
    await years.selectOption(String(y));
    await expect(points).toHaveCount(y*12,{timeout:15000});
    await expect(chart).toContainText((2025-y)+'年4月 ～ 2025年3月');
    await expect(page).toHaveURL(/y=2025&m=3/);
    await unit.selectOption('3');
    await expect(points).toHaveCount(y*4);
    await expect(points.last()).toHaveAttribute('aria-label',/2025年1〜3月 月平均（3か月分）/);
    await expect(points.first()).toHaveAttribute('aria-label',/4〜6月 月平均/);
    await unit.selectOption('1');
    await expect(points).toHaveCount(y*12);
    expect(await chart.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.querySelector('svg')!.getBoundingClientRect().width<=el.clientWidth+1)).toBeTruthy();
  }
  await expect(unit.locator('option')).toHaveText(['1か月ごと','3か月ごと','6か月ごと','1年ごと']);
  await unit.selectOption('6');
  await expect(points).toHaveCount(3);
  await expect(points.nth(1)).toHaveAttribute('aria-label',/販売中 ¥1,595,000.*2024年7〜12月/);
  await unit.selectOption('12');
  await expect(points).toHaveCount(2);
  await expect(points.first()).toHaveAttribute('aria-label',/2024年4〜12月/);
  await unit.selectOption('1');
  await expect(points).toHaveCount(12);
  await expect(chart.locator('path[stroke="#2563eb"]')).toHaveAttribute('d',/^M .*L /);
  const graph=chart.locator('svg');
  await graph.scrollIntoViewIfNeeded();
  const bounds=await graph.boundingBox();
  const readout=chart.locator('[aria-live=polite]').last();
  await points.nth(3).hover();
  await expect(readout).toContainText('販売中 ¥1,570,000');
  const marker=chart.locator('line[pointer-events=none]');
  await expect(marker).toHaveCount(1);
  const box=await marker.boundingBox();
  for(const dx of [-1,0,1,0]){
    await page.mouse.move(box!.x+dx,box!.y+10);
    await expect(readout).toContainText('販売中 ¥1,570,000');
    expect((await graph.boundingBox())!.y).toBeCloseTo(bounds!.y);
  }
  await page.setViewportSize({width:390,height:844});
  await years.selectOption('5');
  await expect(points).toHaveCount(60);
  expect(await chart.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.querySelector('svg')!.getBoundingClientRect().width<=el.clientWidth+1)).toBeTruthy();
  await page.goto('/inventory/sales?y=2025&m=5');
  await unit.selectOption('3');
  await expect(points).toHaveCount(5);
  await expect(points.first()).toHaveAttribute('aria-label',/2024年6月 月平均（1か月分）/);
  await expect(points.last()).toHaveAttribute('aria-label',/2025年4〜5月 月平均（2か月分）/);
});
