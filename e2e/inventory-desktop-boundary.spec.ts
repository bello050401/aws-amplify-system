import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { desktopWorkspaceCss } from '../lib/ui/desktopWorkspaceCss';
import postcss from 'postcss';

const styleFiles = ['components/sales/SaleWorkspaceStyles.tsx','components/sales/SaleFormStyles.tsx','components/sales/PostSaleConfirmation.tsx','components/inventory/PriceEntryScreen.tsx'];
const styles = styleFiles.map(file => desktopWorkspaceCss(readFileSync(file,'utf8').match(/`([\s\S]*?)`(?:\)|;|\})/g)!.find(value=>value.includes('@media'))!.slice(1).replace(/`(?:\)|;|\})$/, ''))).join('\n');

test('desktop scoped CSS retains 2xl cascade and public mobile styles', async({page})=>{
  const plugin=require('../scripts/inventory-desktop-css.cjs');
  const css=(await postcss([plugin()]).process('.grid{display:grid;grid-template-columns:1fr}@media(min-width:1280px){.grid{grid-template-columns:repeat(4,1fr)}}@media(min-width:1536px){.grid{grid-template-columns:repeat(5,1fr)}}',{from:undefined})).css;
  for(const desktop of [true,false])for(const width of [390,1440,1920]){
    await page.setViewportSize({width,height:900});
    await page.setContent(`<style>${css}</style><main class="${desktop?'inventory-desktop':''}"><div class="grid">one</div></main>`);
    expect(await page.locator('.grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(width===1920?5:desktop||width===1440?4:1);
  }
});

for (const desktop of [true,false]) test(`${desktop?'PC':'iPhone app'} shared sale styles at 390px`, async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.setContent(`<style>${styles}</style><main class="${desktop?'inventory-desktop':''}" style="${desktop?'width:1440px':''}"><div class="sale-candidates ${desktop?'desktop-sales':''}"><div class="candidate-table-heading">table heading</div><div class="sale-form"><fieldset><label>one</label><label>two</label></fieldset></div></div><div class="post-sale"><div class="ps-heading">heading</div></div></main>`);
  const columns=await page.locator('fieldset').evaluate(el=>getComputedStyle(el).gridTemplateColumns.match(/minmax\([^)]+\)|\S+/g)!.length);
  expect(columns).toBe(desktop?2:1);
  expect(await page.locator('.ps-heading').evaluate(el=>getComputedStyle(el).display)).toBe(desktop?'flex':'block');
  expect(await page.locator('.candidate-table-heading').evaluate(el=>getComputedStyle(el).display)).toBe(desktop?'grid':'none');
});

test('iPad staff entry redirects before mounting while iPhone and Mac stay independent',async({page})=>{
  const script=readFileSync('scripts/staff-tablet-entry.js','utf8');
  for(const device of [{ua:'iPad',platform:'iPad',touch:5,redirect:true},{ua:'Macintosh',platform:'MacIntel',touch:5,redirect:true},{ua:'iPhone',platform:'iPhone',touch:5,redirect:false},{ua:'Macintosh',platform:'MacIntel',touch:0,redirect:false}]) {
    const result=await page.evaluate(({script,device})=>{
      let destination:string|null=null;
      new Function('navigator','window',script)({userAgent:device.ua,platform:device.platform,maxTouchPoints:device.touch},{location:{search:'?login=staff',hash:'#inventory',replace:(url:string)=>{destination=url}}});
      return destination;
    },{script,device});
    expect(result).toBe(device.redirect?'/inventory?login=staff#inventory':null);
  }
});
