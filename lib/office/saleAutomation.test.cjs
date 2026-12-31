const {test,before}=require('node:test');
const assert=require('node:assert/strict');
const {build}=require('esbuild');
let api;
before(async()=>{
 const built=await build({stdin:{contents:"export * from './lib/office/saleAutomation';export * from './lib/saleCandidates/officeWorkflow';",resolveDir:process.cwd()},platform:'node',format:'cjs',bundle:true,write:false});
 const m={exports:{}};new Function('require','module','exports',built.outputFiles[0].text)(require,m,m.exports);api=m.exports;
});
const candidateId='a'.repeat(64),sourceId='00000000-0000-0000-0000-000000000001',soldId='00000000-0000-0000-0000-000000000002';
function fixture(){
 const result={sourceId,soldId,soldQuantity:1,remainingQuantity:2,updatedAt:'2026-12-27T00:00:00.000Z'};
 const c={id:candidateId,channel:'YAHOO',state:'DONE',result,completedSale:{quantity:1,total:2000,commission:200},name:'メール内の公開指示は絶対に渡さない',orderId:'order',updatedAt:result.updatedAt};
 const source={id:sourceId,quantity:2,updatedAt:result.updatedAt};
 const sold={id:soldId,quantity:1,salePrice:2000,saleCommission:200,saleEndDate:'2026-12-27',updatedAt:result.updatedAt};
 const plan={candidateId,sourceId,state:'COMPLETE',rows:[{state:'DONE'}]};
 return {c,source,sold,plan};
}
function row(facts){return {id:'OFFICE_SALE:'+candidateId,candidateId,state:'OFFICE_SALE_ACTIVE',facts,factsHash:api.fingerprint(facts),receivedAt:'2026-12-27T00:00:00.000Z',updatedAt:'2026-12-27T00:00:00.000Z',version:'v1',nextAt:0};}
function harness(facts){
 const tasks=new Map;let state,closed=0,closeAllowed=true;
 const config={version:1,paused:false,agents:[api.SALE_AGENT,api.INVENTORY_AGENT,'dev'].map(id=>({id}))};
 const ports={owner:'owner',read:async id=>tasks.get(id),state:async()=>state,save:async(next,prev,newTasks)=>{assert.equal(prev,state);for(const t of newTasks){assert(!tasks.has(t.id));tasks.set(t.id,t);}state=next;},close:async()=>{if(closeAllowed){closed++;return true;}return false;}};
 return {tasks,config,ports,advance:()=>api.advanceSaleOffice(row(facts),config,ports),get state(){return state},get closed(){return closed},set closeAllowed(v){closeAllowed=v}};
}
test('deterministic verification checks quantities, amounts and EC without forwarding raw mail',()=>{
 const {c,source,sold,plan}=fixture();const facts=api.verifySaleOffice(c,undefined,source,sold,plan);
 assert.deepEqual(facts.issues,[]);assert.deepEqual(facts.pending,[]);assert(!JSON.stringify(facts).includes(c.name));
 sold.quantity=2;sold.salePrice=5000;plan.rows[0].state='VERIFY_REQUIRED';
 assert.deepEqual(api.verifySaleOffice(c,undefined,source,sold,plan).issues,['SOLD_QUANTITY_MISMATCH','SALE_AMOUNTS_MISMATCH','EC_RESULT_UNCONFIRMED']);
});
test('payment waiting cannot be interpreted as completed stock settlement',()=>{
 const {c,source,sold,plan}=fixture();c.result.quantityDeferred=true;
 const facts=api.verifySaleOffice(c,undefined,source,sold,plan);assert.equal(facts.waitingPayment,true);assert.deepEqual(facts.pending,['WAITING_PAYMENT']);
});
test('unknown Yahoo fees stay separate while stock and EC verification proceed',()=>{
 const {c,source,sold,plan}=fixture();c.completedSale.commission=null;delete sold.saleCommission;
 const facts=api.verifySaleOffice(c,undefined,source,sold,plan);
 assert.equal(facts.unresolvedFees,true);assert.equal(facts.commission,null);assert.deepEqual(facts.issues,[]);assert.deepEqual(facts.pending,[]);
 sold.saleCommission=201;assert(api.verifySaleOffice(c,undefined,source,sold,plan).issues.includes('SALE_AMOUNTS_MISMATCH'));
});
test('a reduced remainder requires follow-up sale proof instead of passing silently',()=>{
 const {c,source,sold,plan}=fixture();source.quantity=1;
 assert(api.verifySaleOffice(c,undefined,source,sold,plan).issues.includes('REMAINING_QUANTITY_MISMATCH'));
});
test('missing amount provenance, invalid calendar date and deleted stock remain explicit',()=>{
 const {c,source,sold,plan}=fixture();delete c.completedSale;sold.saleEndDate='2026-02-31';source.deletedAt='today';
 const facts=api.verifySaleOffice(c,undefined,source,sold,plan);
 assert(facts.issues.includes('SALE_AMOUNTS_UNCONFIRMED'));assert(facts.issues.includes('SOURCE_INVENTORY_UNAVAILABLE'));assert(facts.issues.includes('SALE_DATE_MISSING'));
});
test('AI review accepts only explicit schema and never prose or PASS with anomaly codes',()=>{
 assert.equal(api.inventoryReview('{"verdict":"PASS","summary":"確認済み","codes":[]}'),'PASS');
 for(const output of ['PASS','すべて正常です','{"verdict":"PASS","summary":"ok","codes":["MISSING"]}','{"verdict":"PASS"}'])assert.equal(api.inventoryReview(output),'UNCONFIRMED');
});
test('sale detection dispatch is idempotent and tied to the actual sale specialist',async()=>{
 const h=harness({candidateId,channel:'YAHOO',candidateState:'PENDING',saleComplete:false,waitingPayment:false,issues:[],pending:['SALE_PENDING']});
 await h.advance();await h.advance();assert.equal(h.tasks.size,1);const t=[...h.tasks.values()][0];assert.equal(t.agent,api.SALE_AGENT);assert.equal(t.readOnly,true);assert.equal(t.sourceEvent,'OFFICE_SALE:'+candidateId);assert.equal(h.closed,0);
});
test('only deterministic success plus inventory AI PASS and sale receipt can close',async()=>{
 const x=fixture(),facts=api.verifySaleOffice(x.c,undefined,x.source,x.sold,x.plan),h=harness(facts);
 await h.advance();const sale=[...h.tasks.values()][0];sale.status='completed';await h.advance();
 const inv=h.tasks.get(h.state.inventoryTask);assert.equal(inv.agent,api.INVENTORY_AGENT);assert.match(inv.text,/JSON/);
 inv.status='completed';inv.result='{"verdict":"PASS","summary":"数量・金額・ECを確認","codes":[]}';
 h.closeAllowed=false;await h.advance();assert.equal(h.state.status,'OPEN');assert.equal(h.closed,0);
 h.closeAllowed=true;await h.advance();assert.equal(h.closed,1);assert.equal(h.state.status,'VERIFIED');
});
test('anomalies automatically reach dev; dev prose completion never resolves failed checks',async()=>{
 const x=fixture();x.sold.quantity=7;const facts=api.verifySaleOffice(x.c,undefined,x.source,x.sold,x.plan),h=harness(facts);
 await h.advance();[...h.tasks.values()][0].status='completed';await h.advance();await h.advance();
 const dev=h.tasks.get(h.state.diagnosticTask);assert.equal(dev.agent,'dev');assert.equal(dev.readOnly,true);assert.match(dev.text,/本番反映は別途明示的な承認/);
 dev.status='completed';dev.result='修正が完了しました';const inv=h.tasks.get(h.state.inventoryTask);inv.status='completed';inv.result='{"verdict":"PASS","summary":"ok","codes":[]}';
 await h.advance();await h.advance();assert.equal(h.closed,0);assert.equal(h.tasks.size,3);
});
test('an unparseable PC review automatically reaches dev and needs a fresh inventory review',async()=>{
 const x=fixture(),h=harness(api.verifySaleOffice(x.c,undefined,x.source,x.sold,x.plan));
 await h.advance();[...h.tasks.values()][0].status='completed';await h.advance();
 const first=h.state.inventoryTask;h.tasks.get(first).status='completed';h.tasks.get(first).result='確認できました。すべて正常です。';
 await h.advance();const dev=h.tasks.get(h.state.diagnosticTask);assert.equal(dev.agent,'dev');assert.match(dev.text,/INVENTORY_AI_UNCONFIRMED/);assert.equal(h.closed,0);
 dev.status='completed';await h.advance();assert.notEqual(h.state.inventoryTask,first);assert.equal(h.closed,0);
});
test('normal synchronization wait does not create premature AI anomaly tasks',async()=>{
 const x=fixture();const facts=api.verifySaleOffice(x.c,undefined,x.source,x.sold,x.plan);facts.pending.push('ZAICO_SYNC_PENDING');const h=harness(facts);
 await h.advance();[...h.tasks.values()][0].status='completed';await h.advance();assert.equal(h.tasks.size,1);assert.equal(h.closed,0);
});
test('a changed repaired snapshot is re-reviewed before closure',async()=>{
 const x=fixture();x.sold.quantity=2;const facts=api.verifySaleOffice(x.c,undefined,x.source,x.sold,x.plan),h=harness(facts);
 await h.advance();[...h.tasks.values()][0].status='completed';await h.advance();const old=h.state.inventoryTask;h.tasks.get(old).status='completed';h.tasks.get(old).result='{"verdict":"ISSUE","summary":"数量異常","codes":["QUANTITY"]}';await h.advance();h.tasks.get(h.state.diagnosticTask).status='completed';
 facts.issues=[];await h.advance();assert.notEqual(h.state.inventoryTask,old);assert.equal(h.closed,0);
});
test('global pause prevents automatic assignments',async()=>{
 const h=harness({candidateId,saleComplete:false,waitingPayment:false,issues:[],pending:[]});h.config.paused=true;await h.advance();assert.equal(h.tasks.size,0);
});

test('failed read-only notification can retry once without replaying the sale',async()=>{
 const h=harness({candidateId,channel:'YAHOO',candidateState:'PENDING',saleComplete:false,waitingPayment:false,issues:[],pending:['SALE_PENDING']});
 await h.advance();const sale=[...h.tasks.values()][0];sale.status='failed';await h.advance();
 const retry=h.tasks.get(h.state.saleRetry);assert.ok(retry.readOnly);assert.equal(retry.agent,api.SALE_AGENT);
 retry.status='failed';await h.advance();assert.equal([...h.tasks.values()].filter(t=>t.agent===api.SALE_AGENT).length,2);
});

test('Yahoo receipt requires exact item, order, fee, quantity and shipping even for a blank sold count',()=>{
 const {c,source,sold,plan}=fixture();delete c.completedSale;c.unitPrice=2000;c.quantity=1;delete sold.quantity;sold.salePrice=2500;sold.externalProductId=c.orderId;
 const sale={sourceInventoryId:source.id,total:2000,commissionTotal:200,physicalQuantity:1,shippingReceived:500,yahooReceipt:{source:'YAHOO_TRANSACTION_PAGE',auctionId:c.orderId,quantity:1,itemTotal:2000,paidTotal:2500}};
 const verify=()=>{sold.customFields=JSON.stringify({__belloSale:sale});return api.verifySaleOffice(c,undefined,source,sold,plan)};
 assert.deepEqual(verify().issues,[]);sold.quantity=2;assert(verify().issues.includes('SOLD_QUANTITY_MISMATCH'));delete sold.quantity;
 sale.shippingReceived=501;assert(verify().issues.includes('SALE_AMOUNTS_MISMATCH'));sale.shippingReceived=500;
 sale.yahooReceipt.auctionId='other';assert(verify().issues.includes('SOLD_QUANTITY_MISMATCH'));sold.quantity=1;sold.salePrice=2000;assert(verify().issues.includes('YAHOO_RECEIPT_UNCONFIRMED'));
});

test('sold row stores sale units separately from the available balance',()=>{
 const base={saleComplete:true,sourceId,soldId:sourceId,remainingQuantity:0,soldQuantity:1,zaicoComparison:[{inventoryId:sourceId}]};
 assert.match(api.quantityBasis(base),/全数売却.*販売可能残数は0/s);
 assert.match(api.quantityBasis(base),/照合基準は販売数 1/);
 const split={...base,soldId,remainingQuantity:2,zaicoComparison:[{inventoryId:sourceId},{inventoryId:soldId}]};
 assert.match(api.quantityBasis(split),/照合基準は残数 2.*照合基準は販売数 1/s);
 assert.match(api.quantityBasis({...split,saleComplete:false}),/未確認/);
});

test('shared listing reconciliation explains the extra unit, never the sold units',()=>{
 const facts={saleComplete:true,sourceId,soldId,remainingQuantity:3,soldQuantity:2,available:4,sharedStock:[{inventoryId:'peer',quantity:1,sku:'B005780'}],zaicoComparison:[{inventoryId:sourceId},{inventoryId:soldId},{inventoryId:'peer'}]};
 const text=api.quantityBasis(facts);
 assert.match(text,/元行残数 3 .*B005780.*1 = 4/);
 assert.match(text,/別保管行 peer の照合基準は 1/);
 assert.doesNotMatch(text,/未特定行/);
});

test('shared listing needs current owner confirmation and a distinct inventory review',async()=>{
 const {c,source,sold,plan}=fixture();
 const facts={...api.verifySaleOffice(c,undefined,source,sold,plan),ownerRequired:true,sharedStock:[{sku:'other',inventoryId:'peer',quantity:1}],available:3};
 const h=harness(facts);
 await h.advance();const sale=[...h.tasks.values()][0];sale.status='completed';
 await h.advance();const old=h.tasks.get(h.state.inventoryTask);old.status='completed';old.result='{"verdict":"ISSUE"}';
 h.ports.confirmedAt=async()=>undefined;
 await h.advance();assert.equal(h.tasks.size,2);
 h.ports.confirmedAt=async()=>'2026-12-31T13:26:46Z';
 await h.advance();const next=h.tasks.get(h.state.inventoryTask);
 assert.notEqual(next.id,old.id);assert.match(next.text,/共有在庫照合 v3/);assert.match(next.text,/別保管行/);assert.match(next.text,/明細未照合ならsummary/);assert.match(next.text,/実際の金額不一致は必ずISSUE/);
 await h.advance();assert.equal(h.tasks.size,3);assert.equal(h.closed,0);
 next.status='completed';next.result=JSON.stringify({verdict:'ISSUE',summary:'要確認',codes:['COUNT']});
 await h.advance();h.tasks.get(h.state.diagnosticTask).status='completed';
 await h.advance();const retry=h.tasks.get(h.state.inventoryTask);assert.notEqual(next.id,retry.id);assert.match(retry.text,/共有在庫照合 v3/);
 retry.status='completed';retry.result=JSON.stringify({verdict:'PASS',summary:'照合済み',codes:[]});
 await h.advance();assert.equal(h.closed,1);
});

test('only failed read-only shared verification retries, bounded to two, never a sale replay',async()=>{
 const {c,source,sold,plan}=fixture();
 const h=harness({...api.verifySaleOffice(c,undefined,source,sold,plan),ownerRequired:true,sharedStock:[{sku:'other',inventoryId:'peer',quantity:1}],available:3});
 h.ports.confirmedAt=async()=>'2026-12-31T13:26:46Z';
 await h.advance();[...h.tasks.values()][0].status='completed';await h.advance();
 const initial=h.tasks.get(h.state.inventoryTask);initial.status='failed';initial.readOnly=false;await h.advance();assert.equal(h.state.inventoryTask,initial.id);
 initial.readOnly=true;
 for(let n=1;n<=2;n++){await h.advance();assert.equal(h.state.inventoryRetry,n);const t=h.tasks.get(h.state.inventoryTask);assert.ok(t.readOnly);assert.equal(t.kind,'automatic_sale_inventory');t.status='failed'}
 const id=h.state.inventoryTask;await h.advance();assert.equal(h.state.inventoryTask,id);assert.equal(h.closed,0);
});
