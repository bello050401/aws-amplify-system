import {expect,test} from '@playwright/test';

for(const width of [320,390,1280]) {
  test('workflow comparison follows category date and current-only selection at '+width,async({page})=>{
    await page.setViewportSize({width,height:900});
    await page.goto('/?view=inventory&fixture=comparison&compareDay=2026-10-31');
    const amount=page.getByRole('region',{name:'作業状況別の在庫金額の比較',exact:true});
    await expect(amount).toBeVisible();
    await expect(amount).toContainText('2026/10/31');
    await expect(amount).toContainText('合計の増減');
    await expect(amount.getByRole('table')).toContainText('pt');
    await page.getByText('作業状況別の数量を見る',{exact:true}).click();
    const quantity=page.getByRole('region',{name:'作業状況別の在庫数量の比較',exact:true});
    await expect(quantity).toBeVisible();await expect(quantity).toContainText('2026/10/31');
    for(const section of [amount,quantity]){
      const rings=section.locator('.analysis-paired-period');
      const prior=await rings.nth(0).boundingBox(),current=await rings.nth(1).boundingBox();
      expect(Math.abs(prior!.y-current!.y)).toBeLessThan(2);
      expect(current!.x).toBeGreaterThan(prior!.x);
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.getByRole('button',{name:'3週間前',exact:true}).click();
    await expect(page.getByRole('status',{name:'作業状況別の在庫金額の比較状況'})).toContainText('この日の作業状況別の記録はありません。');
    await expect(amount).toHaveCount(0);
    await page.getByRole('button',{name:'現在のみ',exact:true}).click();
    await expect(page.getByRole('region',{name:'作業状況別の在庫金額',exact:true})).toBeVisible();
    await expect(amount).toHaveCount(0);
  });
}
