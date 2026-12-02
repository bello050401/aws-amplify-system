import { test, expect, devices } from '@playwright/test';

for (const device of ['iPhone 13', 'iPad Pro 11', 'iPad Pro 11 landscape', 'Desktop Chrome']) {
  const { defaultBrowserType, ...context } = devices[device];
  test.describe(device, () => {
    test.use(context);
    test('PC navigation, table and filters remain desktop in both orientations', async ({ page, baseURL }) => {
      await page.context().addCookies([{name:'__inv_e2e_role', value:'ADMIN:e2e-local-test-token-not-a-real-secret-32c', url:baseURL!}]);
      await page.goto('/inventory');
      for(const size of [{width:390,height:844},{width:844,height:390},{width:650,height:900}]) {
        await page.setViewportSize(size);
        await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content','width=1440');
        await expect(page.getByRole('navigation',{name:'PC版主要ナビゲーション'})).toBeVisible();
        await expect(page.getByRole('navigation',{name:'主要ナビゲーション',exact:true})).toHaveCount(0);
        await expect(page.locator('aside').first()).toBeVisible();
        await expect(page.getByRole('table').first()).toBeVisible();
        await expect(page.getByRole('button',{name:/フィルター/})).toBeHidden();
      }
      await page.goto('/inventory/e2e-inv-1');
      await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content','width=1440');
      await expect(page.getByRole('navigation',{name:'PC版主要ナビゲーション'})).toBeVisible();
    });
    test('signed-out deep link remains in PC login', async ({page})=>{
      await page.goto('/inventory/e2e-inv-1');
      await expect(page).toHaveURL(/\/inventory\/login/);
      await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content','width=1440');
    });
  });
}

test('large desktop retains its native width',async({page})=>{
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/inventory/login');
  expect(await page.evaluate(()=>innerWidth)).toBe(1920);
});
