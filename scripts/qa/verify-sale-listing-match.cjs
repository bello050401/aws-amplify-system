const {build}=require('esbuild'),vm=require('node:vm'),assert=require('node:assert/strict');
(async()=>{
 const channels={BASE:{listingId:'166992886'},MERCARI_SHOPS:{listingId:'mercari1'}};
 let native=[],workflows=[],manual={snapshot:{products:[]},links:[]},reads=0;
 class ScanCommand{constructor(input){this.input=input;}}
 const ports={'server-only':{},'@aws-sdk/lib-dynamodb':{ScanCommand},'@/lib/inventory/categoryPersistence':{inventoryTable:n=>n,inventoryDdb:{send:async()=>({Items:native})}},'../listing/econveni/runtimeStore':{readEconveniCatalog:async()=>{reads++;return workflows;}},'../listing/econveni/manualSync':{readManualSync:async()=>manual},'./yahooListingMatch':{collectYahooInventoryIds:()=>{throw Error('Unexpected Yahoo matching');}}};
 const b=await build({entryPoints:['lib/saleCandidates/listingMatch.ts'],bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'ports',setup(b){b.onResolve({filter:/.*/},a=>a.kind==='entry-point'?undefined:{path:a.path,external:true});}}]});
 const module={exports:{}};vm.runInNewContext(b.outputFiles[0].text,{module,exports:module.exports,require:n=>{if(!(n in ports))throw Error('Unexpected '+n);return ports[n];},Set,Map});
 const match=module.exports.exactListingInventoryIds;
 const same=(actual,expected)=>assert.deepEqual(Array.from(actual).sort(),expected.sort());
 manual.snapshot.products=[{productId:'product-a',inventoryMarker:null,channels}];workflows=[{inventoryId:'stock-a',save:{productId:'product-a'},channels}];same(await match('BASE','166992886'),['stock-a']);
 native=[{inventoryId:'stock-a'}];same(await match('BASE','166992886'),['stock-a']);
 workflows.push({inventoryId:'stock-b',save:{productId:'product-a'},channels});same(await match('BASE','166992886'),['stock-a','stock-b']);
 native=[{inventoryId:'stock-c',deletedAt:'deleted'}];workflows=[{inventoryId:'stock-a',save:{productId:'different'},channels:{BASE:{listingId:'different'}}}];same(await match('BASE','166992886'),[]);
 workflows=[{inventoryId:'stock-a',save:{productId:'product-a'},channels}];native=[];same(await match('MERCARI_SHOPS','mercari1'),['stock-a']);
 manual.snapshot.products[0].inventoryMarker='different-owner';same(await match('BASE','166992886'),[]);manual.snapshot.products[0].inventoryMarker=null;
 const before=reads;same(await match('BASE','invalid'),[]);assert.equal(reads,before);
 console.log('PASS native BASE workflow ID; deduplication; ambiguity preserved; exact-only/deleted rejection; Mercari preserved; malformed ID no reads');
})().catch(e=>{console.error(e);process.exitCode=1;});
