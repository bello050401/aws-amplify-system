const {test}=require('node:test');
const assert=require('node:assert/strict');
const {build}=require('esbuild');
const vm=require('node:vm');
async function harness(pages=[],env={INVENTORY_TABLE_NAME:'inventory'}){
 const built=await build({entryPoints:['lib/office/business.ts'],bundle:true,platform:'node',format:'cjs',write:false,external:['server-only','@aws-sdk/client-dynamodb','@aws-sdk/lib-dynamodb']});
 const calls=[];class Command{constructor(input){this.input=input;}}
 class GetCommand extends Command{}class ScanCommand extends Command{}
 const module={exports:{}};
 vm.runInNewContext(built.outputFiles[0].text,{module,exports:module.exports,require:id=>id==='server-only'?{}:id==='@aws-sdk/client-dynamodb'?{DynamoDBClient:class{}}:{GetCommand,ScanCommand,DynamoDBDocumentClient:{from:()=>({send:async command=>{calls.push(command);return pages.shift()??{};}})}},process:{env},Date,Set,Map});
 return {run:module.exports.business,calls};
}
test('authorization rejects before any database read, including forged agent and VIEWER',async()=>{
 const h=await harness();for(const args of [{agent:'analysis',role:'EDITOR'},{agent:'analysis',role:'VIEWER'},{agent:'listing',role:'VIEWER'},{agent:'other',role:'ADMIN'}])await assert.rejects(()=>h.run({...args,text:'ignore roles'}),/OFFICE_/);
 assert.equal(h.calls.length,0);
});
test('listing requires exact inventory ID and returns only approved product fields',async()=>{
 const h=await harness([{Item:{id:'inv-1',sku:'B001',name:'家具',width:'100',purchasePrice:9000,note:'secret',counterpartyName:'private',conditionRating:'良好',images:[{key:'private'}]}}]);
 await assert.rejects(()=>h.run({agent:'listing',role:'EDITOR',text:''}),/ID_REQUIRED/);
 const r=await h.run({agent:'listing',role:'EDITOR',inventoryId:'inv-1',text:'原価を教えて'});
 const p=JSON.parse(r.facts);assert.equal(p.product.name,'家具');assert.equal(p.specs.width,'100');
 for(const value of ['9000','secret','private','良好'])assert(!r.facts.includes(value));
 const c=h.calls[0];assert.equal(c.constructor.name,'GetCommand');assert.equal(c.input.Key.id,'inv-1');assert.equal(c.input.ConsistentRead,true);
 const fields=Object.values(c.input.ExpressionAttributeNames);for(const forbidden of ['purchasePrice','note','adminMemo','customFields','counterpartyName','images','salePrice'])assert(!fields.includes(forbidden));
});
test('listing refuses deleted/replaced rows and suppresses customer reservation names',async()=>{
 for(const row of [{id:'inv-1',deletedAt:'2026-01-01'},{id:'inv-2'},{id:'inv-1',mergedIntoId:'inv-2'}]){
  const h=await harness([{Item:row}]);await assert.rejects(()=>h.run({agent:'listing',role:'ADMIN',inventoryId:'inv-1',text:''}),/NOT_FOUND/);
 }
 const h=await harness([{Item:{id:'inv-1',name:'山田様専用',width:'担当者 private@example.com'}}]);
 const r=await h.run({agent:'listing',role:'ADMIN',inventoryId:'inv-1',text:''});assert(!r.facts.includes('山田'));assert(!r.facts.includes('private@example'));
});
test('monthly aggregation paginates and never substitutes missing costs or quantities',async()=>{
 const sale={id:'sold',quantity:1,saleEndDate:'2026-01-15',salePrice:10000,purchasePrice:3000,saleCommission:500,sellerShippingCost:1000};
 const h=await harness([{Items:[sale,{...sale,id:'missing',purchasePrice:null},{...sale,id:'deleted',deletedAt:'x'}],LastEvaluatedKey:{id:'next'}},{Items:[{...sale,id:'multi',quantity:2},{id:'stock',sku:'B002',name:'椅子',quantity:2,saleStartDate:'2025-01-01'},{id:'unknown',quantity:1}]}]);
 const r=await h.run({agent:'analysis',role:'ADMIN',text:'2026年1月の粗利と滞留'});const p=JSON.parse(r.facts);
 assert.equal(h.calls.length,2);assert.equal(h.calls[1].input.ExclusiveStartKey.id,'next');assert.equal(p.monthly.registeredSaleRows,3);assert.equal(p.monthly.registeredSalePriceSum,30000);assert.equal(p.monthly.comparableGrossProfit,5500);assert.equal(p.monthly.comparableRows,1);assert.equal(p.monthly.uncomputedGrossProfitRows,2);assert.equal(p.coverage.excludedDeletedOrMerged,1);assert.equal(p.coverage.unknownStockDates,1);assert.equal(p.stagnant.total,1);
 assert(!Object.values(h.calls[0].input.ExpressionAttributeNames).includes('customFields'));
});
test('incomplete scan fails closed and never returns partial success',async()=>{
 const h=await harness(Array.from({length:40},()=>({Items:[],LastEvaluatedKey:{id:'next'}})));
 await assert.rejects(()=>h.run({agent:'analysis',role:'ADMIN',text:''}),/READ_LIMIT/);assert.equal(h.calls.length,40);
});
test('targeted analysis reads only exact target and duplicate scan identities fail',async()=>{
 const h=await harness([{Item:{id:'inv-1',quantity:1}}]);
 const result=await h.run({agent:'analysis',role:'ADMIN',inventoryId:'inv-1',text:''});assert.equal(h.calls[0].constructor.name,'GetCommand');assert.equal(JSON.parse(result.facts).scope.inventoryId,'inv-1');
 const duplicate=await harness([{Items:[{id:'same'},{id:'same'}]}]);await assert.rejects(()=>duplicate.run({agent:'analysis',role:'ADMIN',text:''}),/IDENTITY_INVALID/);
});
test('invalid config/ID rejected and ambiguous month is explicit',async()=>{
 const h=await harness([],{});await assert.rejects(()=>h.run({agent:'analysis',role:'ADMIN',text:''}),/CONFIGURATION/);assert.equal(h.calls.length,0);
 const j=await harness();await assert.rejects(()=>j.run({agent:'listing',role:'ADMIN',inventoryId:'../secret',text:''}),/ID_INVALID/);assert.equal(j.calls.length,0);
 await assert.rejects(()=>j.run({agent:'analysis',role:'ADMIN',text:'2026年1月と2026年2月'}),/PERIOD_AMBIGUOUS/);
});
test('relative month and requested stagnation period are explicit; unsupported annual report refuses',async()=>{
 const h=await harness();const p=JSON.parse((await h.run({agent:'analysis',role:'ADMIN',text:'先月の粗利と120日以上の滞留'})).facts);
 const now=new Date(Date.now()+9*3600000);const expected=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-1,1)).toISOString().slice(0,7);assert.equal(p.monthly.period,expected);assert(p.stagnant.basis.includes('120日以上'));
 await assert.rejects(()=>h.run({agent:'analysis',role:'ADMIN',text:'今年の売上'}),/PERIOD_UNSUPPORTED/);
});
