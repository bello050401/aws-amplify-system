const http=require('node:http'), assert=require('node:assert/strict'), path=require('node:path'),fs=require('node:fs');
const {chromium}=require('playwright');
const seen=[];
const server=http.createServer((req,res)=>{seen.push(req.url);res.setHeader('Content-Type','text/html');res.end('test')});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const ext=path.resolve(process.argv[2]||'.');
 const ctx=await chromium.launchPersistentContext(fs.mkdtempSync(path.resolve('../../../ec-proof-')),{channel:'chromium',headless:true,args:['--disable-extensions-except='+ext,'--load-extension='+ext,'--no-proxy-server','--host-resolver-rules=MAP *.e-conveni.net 127.0.0.1, MAP * ~NOTFOUND']});
 try{
 const page=await ctx.newPage(),url='http://smart.e-conveni.net:'+server.address().port;
 await page.goto(url+'/product_listing.php?query=test');
 assert(seen.some(x=>x.includes('query=test')));
 const links=['/exhibit/mercariShopsDeleteProductInput.php?products_id=TEST','/base_cancel.php','/yahoo_cancel.php','/functions.php?action=clear_product','/functions.php?action=mercariShops_clear_product','/functions.php?action=base_clear_product','/product_listing.php?action=mercariShops_stop_together','/product_listing.php?action=yahoo_stop_together'];
 for(const link of links){
 const target=link.includes('DeleteProduct')?url.replace('smart.','img.'):url;
 const p=await ctx.newPage();
 console.log(link);await assert.rejects(()=>p.goto(target+link),/ERR_BLOCKED_BY_CLIENT/);
 await p.close();
 }
 for(const [method,link] of [['POST','/functions.php'],['POST','/product_listing.php'],['DELETE','/item'],['GET',links[0]]]){
 const failed=await page.evaluate(async([method,link])=>fetch(link,{method}).then(()=>false,()=>true),[method,link]);
 assert(failed,method+link);
 }
 assert.deepEqual(seen.filter(x=>!x.includes('favicon')),['/product_listing.php?query=test']);
 console.log('PASS 8 direct links + 4 background requests blocked. Only read reached loopback.');
 }finally{await ctx.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close());
