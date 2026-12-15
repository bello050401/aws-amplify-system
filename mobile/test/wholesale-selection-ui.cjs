const {chromium,expect}=require('@playwright/test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');

async function startFixture(){
 const path=require('node:path'),http=require('node:http'),esbuild=require('esbuild'),sync=require('node:fs');
 const root=path.resolve(__dirname,'../..'),out=path.join(root,'artifacts/wholesale-selection-review');sync.mkdirSync(out,{recursive:true});
 sync.writeFileSync(path.join(out,'main.tsx'),"import React from 'react';\nimport {createRoot} from 'react-dom/client';\nimport {WholesaleScreen} from '../../mobile/src/ui/WholesaleScreen';\nimport {WholesaleController} from '../../mobile/src/domain/wholesale';\nimport {wholesaleRecoveryStore} from '../../lib/listing/wholesaleRecovery';\n(window as any).recoveryStore=wholesaleRecoveryStore;\nconst row=(id:string,name:string,quantity:number,extra={})=>({id,name,quantity,displayId:id,updatedAt:'v1',purchaseAmount:100,shipping:0,totalCost:100,sellingDays:2,saleStartDate:null,imageUrl:null,alreadyWholesale:false,...extra});\nconst items=[row('B005003','【業者間】ELUX B005003',33,{alreadyWholesale:true}),row('OTHER','別の商品',1),row('TITLE','【業者間】タイトルのみ',3),row('SINGLE','業者間単品',1,{alreadyWholesale:true}),row('PENDING','数量反映待ち',4,{ecQuantityPending:true})];\n(window as any).calls=[];\nconst ports={load:async()=>({items,canEdit:true,snapshotVersion:'snapshot',checkedAt:null,warnings:[],unlinkedCount:0,ambiguousCount:0}),newMutationId:()=> 'qa-only',save:async(request:any)=>{(window as any).calls.push(structuredClone(request));return {results:request.items.map((i:any)=>({id:i.id,status:'saved',...(i.id==='B005003'?{splitId:'fixture-child',remainingQuantity:32,updatedAt:'v2'}:{})}))};}};\nconst controller=new WholesaleController(ports);(window as any).controller=controller;\ncreateRoot(document.getElementById('root')!).render(<WholesaleScreen ports={ports} offline={false} onClose={()=>{}} controller={controller}/>);\r\n");
 esbuild.buildSync({entryPoints:[path.join(out,'main.tsx')],bundle:true,outfile:path.join(out,'ui.js'),platform:'browser',format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},alias:{'react-native':path.join(root,'mobile/node_modules/react-native-web'),'react':path.join(root,'mobile/node_modules/react'),'react-dom':path.join(root,'mobile/node_modules/react-dom')},nodePaths:[path.join(root,'mobile/node_modules')]});
 const server=http.createServer((req,res)=>{if(req.method!=='GET'){res.writeHead(405);return res.end();}if(req.url==='/ui.js'){res.setHeader('Content-Type','text/javascript');return sync.createReadStream(path.join(out,'ui.js')).pipe(res);}res.setHeader('Content-Type','text/html');res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body,#root{height:100%;margin:0}</style><div id="root"></div><script src="/ui.js"></script>');});
 await new Promise(resolve=>server.listen(43156,'127.0.0.1',resolve));return server;
}

async function run(){
 const server=process.env.WHOLESALE_SELECTION_UI_URL?null:await startFixture();
 const browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 const errors=[],external=[];page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(!r.url().startsWith('http://127.0.0.1:43156/')&&!r.url().startsWith('data:'))external.push(r.url());});
 try{
 await page.goto(process.env.WHOLESALE_SELECTION_UI_URL||'http://127.0.0.1:43156/');
 const box=name=>page.getByRole('checkbox',{name:name+'を選択',exact:true});
 const elux=box('【業者間】ELUX B005003'),other=box('別の商品'),title=box('【業者間】タイトルのみ');
 await expect(other).toBeEnabled();await other.click();await expect(other).toHaveAttribute('aria-checked','true');
 await expect(elux).toBeEnabled();await elux.scrollIntoViewIfNeeded();const b=await elux.boundingBox();assert(b.width>=44&&b.height>=44,'44px touch target');await page.mouse.click(b.x+b.width/2,b.y+b.height/2);
 await expect(elux).toHaveAttribute('aria-checked','true');await expect(other).toHaveAttribute('aria-checked','true');
 const quantity=page.getByLabel('【業者間】ELUX B005003の業者間数量',{exact:true});await expect(quantity).toHaveValue('1');
 await quantity.fill('33');await expect(page.getByText('設定済みの商品は一部分割のみです。1〜32点の整数を入力してください。',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'業者間行きにする（2件）',exact:true})).toBeDisabled();await quantity.fill('1');
 await title.click();await expect(title).toHaveAttribute('aria-checked','true');await title.click();
 await expect(box('業者間単品')).toBeDisabled();await expect(box('数量反映待ち')).toBeDisabled();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'390px no horizontal overflow');
 const save=page.getByRole('button',{name:'業者間行きにする（2件）',exact:true});await save.click();
 await expect(page.getByText('業者間への移動を最終確認',{exact:true})).toBeVisible();await expect(page.getByText(/業者間 1点 \/ 元の在庫の残数 32点/)).toBeVisible();
 await page.getByRole('button',{name:'キャンセル',exact:true}).click();assert.equal(await page.evaluate(()=>window.calls.length),0,'cancel does not save');
 await expect(elux).toHaveAttribute('aria-checked','true');await expect(other).toHaveAttribute('aria-checked','true');
 await save.click();await page.getByRole('button',{name:'この内容で確定',exact:true}).click();
 await expect(page.getByRole('button',{name:'業者間行きにする（0件）',exact:true})).toBeVisible();
 await expect(page.getByText('業者間への移動を最終確認',{exact:true})).toBeHidden();
 const calls=await page.evaluate(()=>window.calls);assert.equal(calls.length,1);assert.deepEqual(calls[0].items.map(i=>({id:i.id,quantity:i.quantity})),[{id:'B005003',quantity:1},{id:'OTHER',quantity:1}]);
 await expect(elux).toBeEnabled();await expect(quantity).toHaveValue('1');assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 await fs.mkdir('artifacts/wholesale-selection-review',{recursive:true});await page.screenshot({path:'artifacts/wholesale-selection-review/mobile-390.png',fullPage:true});
 // A mixed result can refresh and leave after its original request is durable.
 await page.reload();await expect(box('別の商品')).toBeEnabled();
 await page.evaluate(async()=>{const c=window.controller,original=c.ports.load,disk={value:null};c.ports.load=async()=>({...await original(),recoveryOwner:'fixture-owner'});c.ports.recovery=async()=>({read:async()=>disk.value,write:async value=>{disk.value=structuredClone(value);},clear:async()=>{disk.value=null;}});c.ports.save=async request=>{window.calls.push(structuredClone(request));return {results:request.items.map(i=>({id:i.id,status:i.id==='OTHER'?'saved':'unknown',message:i.id==='OTHER'?'追加済み':'MERCARI_SHOPS：サーバーの再認証が必要です'}))};};await c.load();});
 await box('別の商品').click();await box('【業者間】ELUX B005003').click();await page.getByRole('button',{name:'業者間行きにする（2件）',exact:true}).click();await page.getByRole('button',{name:'この内容で確定',exact:true}).click();
 await expect(page.getByText(/5件 · 選択 1件/)).toBeVisible();await expect(page.getByRole('button',{name:'ホームへ戻る',exact:true})).toBeEnabled();const reload=page.getByRole('button',{name:'最新情報を再読み込み',exact:true});await expect(reload).toBeEnabled();await reload.click();await expect(page.getByText(/5件 · 選択 1件/)).toBeVisible();await expect(box('別の商品')).toHaveAttribute('aria-checked','false');await expect(box('【業者間】ELUX B005003')).toHaveAttribute('aria-checked','true');assert.equal(await page.evaluate(()=>window.calls.length),1);await expect(page.getByRole('button',{name:'同じ操作の結果を再確認',exact:true})).toBeEnabled();
 await page.screenshot({path:'artifacts/wholesale-selection-review/mobile-mixed-390.png',fullPage:true});assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 // A real touch on an unrelated row archives the unknown request and selects
 // only the tapped row. Original unknown IDs remain visibly blocked.
 await page.reload();await expect(box('別の商品')).toBeEnabled();
 await page.evaluate(async()=>{const c=window.controller,original=c.ports.load,disk=new Map();let sequence=0;c.ports.load=async()=>({...await original(),recoveryOwner:'touch-owner'});c.ports.recovery=async owner=>window.recoveryStore({getItem:key=>disk.get(key)??null,setItem:(key,value)=>disk.set(key,value),removeItem:key=>disk.delete(key)},owner);c.ports.newMutationId=()=>`touch-request-${++sequence}`;c.ports.save=async request=>{window.calls.push(structuredClone(request));return {results:request.items.map(i=>({id:i.id,status:window.calls.length===1?'unknown':'saved'}))};};await c.load();});
 await elux.tap();await page.getByRole('button',{name:'業者間行きにする（1件）',exact:true}).tap();await page.getByRole('button',{name:'この内容で確定',exact:true}).tap();
 await expect(elux).toBeDisabled();await expect(page.getByRole('button',{name:'全解除',exact:true})).toBeDisabled();await expect(other).toBeEnabled();
 await other.scrollIntoViewIfNeeded();await other.tap();await expect(other).toHaveAttribute('aria-checked','true');await expect(elux).toHaveAttribute('aria-checked','false');await expect(elux).toBeDisabled();await expect(page.getByRole('button',{name:'業者間行きにする（1件）',exact:true})).toBeEnabled();
 assert.equal(await page.evaluate(()=>window.calls.length),1,'first touch does not resubmit original');assert.equal(await other.locator('span').count(),0,'checkbox contains no selectable text glyph');assert.equal(await page.evaluate(()=>getSelection().toString()),'');
 await page.screenshot({path:'artifacts/wholesale-selection-review/mobile-touch-selected-390.png',fullPage:true});
 await page.getByRole('button',{name:'全解除',exact:true}).tap();await page.getByRole('button',{name:'保管した1件の結果を確認',exact:true}).click();await expect(elux).toBeEnabled();assert.deepEqual(await page.evaluate(()=>window.calls[1]),await page.evaluate(()=>window.calls[0]));
 await page.screenshot({path:'artifacts/wholesale-selection-review/mobile-touch-archive-390.png',fullPage:true});assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 const result={passed:true,viewport:'390x844',checks:['44px real hit target','tagged33 partial1 and mixed selection','full33 invalid','title-only selectable','tagged single blocked','pending blocked','cancel retains selection no save','confirm exact quantities','parent32 selectable after internal split','no overflow','no external calls','mixed result successful row unselected','read-only refresh while unknown','home enabled with durable receipt','refresh does not save again','first unrelated touch archives without save','unresolved receipt IDs remain disabled','checkbox contains no text glyph','archived retry preserves original mutation'],nativeDeviceVerified:false,productionMutation:false};
 await fs.writeFile('artifacts/wholesale-selection-review/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 }finally{await browser.close();if(server)await new Promise(resolve=>server.close(resolve));}
}
run().catch(error=>{console.error(error);process.exitCode=1;});

