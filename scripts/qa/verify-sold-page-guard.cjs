const assert=require('node:assert/strict');
const {buildSync}=require('esbuild');
const bundle=buildSync({entryPoints:['lib/listing/soldPageGuard.ts'],bundle:true,platform:'node',format:'cjs',write:false,external:['@/lib/inventory/categoryPersistence','@aws-sdk/lib-dynamodb']});
const guard={exports:{}};
let pages=[];
const db={inventoryTable:()=> 'history',inventoryDdb:{send:async()=>pages.shift()},getInventoryRaw:async()=>({})};
require('node:vm').runInNewContext(bundle.outputFiles[0].text,{module:guard,exports:guard.exports,require:k=>k.endsWith('categoryPersistence')?db:require(k)});
const {protectSoldPage,protectedStop}=guard.exports;
(async()=>{
 const markets={BASE:'ベイス',YAHOO:'ヤフオク',MERCARI_SHOPS:'メルカリShops'};
 for(const [source,market] of Object.entries(markets)){
  for(const target of Object.keys(markets)){
   assert.equal(protectSoldPage({market,saleEndDate:'2026-12-31'},target),source===target);
   pages=[{Items:[],LastEvaluatedKey:{id:'a'}},{Items:[{fieldName:'売却登録',newValue:JSON.stringify({changes:{market}})}]}];
   assert.equal(await protectedStop('parent',target),source===target);
  }
 }
 assert(protectSoldPage({customFields:'{'},'BASE'));
 assert(protectSoldPage({saleEndDate:'today'},'BASE'));
 assert(protectSoldPage({customFields:{__belloYahooPayment:{state:'WAITING'}}},'YAHOO'));
 assert(!protectSoldPage({market:'直接取引',saleEndDate:'today'},'BASE'));
 console.log('PASS origin guard, split parent history, other channels, direct sale, pending and ambiguous data');
})().catch(e=>{console.error(e);process.exitCode=1});
