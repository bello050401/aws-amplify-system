import assert from 'node:assert/strict';
import fs from 'node:fs';
import {performance} from 'node:perf_hooks';
import {buildInventoryValue,parseInventoryValue,donutSegments,type ValueSource} from '../lib/inventory/inventoryValue';
const cats=['補修待ち','撮影待ち','出品待ち','販売中','川越移動予定','売り切れ','発送完了','入金待ち','事務所備品','保留','五十嵐さん','複数在庫 未出品','複数在庫未出品','業者間','出品中','未入金','コーディネート用','破棄','廃棄','出荷指示済','出荷指示済み','発送済み','無償提供','売り切れ 未入金'].map((name,i)=>({id:String(i),name}));
const r=(id:string,extra:Partial<ValueSource>={}):ValueSource=>({id,quantity:2,purchasePrice:1000,categoryIds:['3'],...extra});
let cases=0;
function test(name:string,run:()=>void){run();cases++;console.log('PASS',name);}
const calc=(rows:ValueSource[])=>buildInventoryValue(rows,cats,'2026-11-13T08:00:00.000Z');
test('unit cost × quantity; round-trip and all groups sum',()=>{const v=calc([r('a'),r('b',{quantity:3,purchasePrice:1188,categoryIds:['0']})]);assert.equal(v.total,5564);assert.equal(v.quantity,5);assert.deepEqual(parseInventoryValue(JSON.stringify(v)),v);assert.equal(donutSegments(v.groups).reduce((n,g)=>n+g.length,0),100);});
test('multiple categories, duplicate IDs and stale legacy category do not double count',()=>{const v=calc([r('a',{categoryIds:['3','4','3'],categoryId:'0'})]);assert.equal(v.total,2000);assert.equal(v.groups[3].amount,2000);assert.equal(v.groups[0].amount,0);});
test('legacy categories retained; empty and unmapped multiple stock joins selling once',()=>{const v=calc([r('a',{categoryIds:undefined,categoryId:'0'}),r('b',{categoryIds:[],categoryId:'3'}),r('c',{categoryIds:['4']})]);assert.equal(v.total,6000);assert.equal(v.quantity,6);assert.equal(v.groups[0].amount,2000);assert.equal(v.groups.find(g=>g.key==='selling')!.amount,4000);assert.equal(v.groups.find(g=>g.key==='other')!.amount,0);});
test('sold retained quantity, shipment, deleted and equipment excluded',()=>{assert.equal(calc([r('a',{categoryIds:['5']}),r('b',{categoryIds:['6']}),r('c',{categoryIds:['8']}),r('d',{deletedAt:'2026-01-01'})]).total,0);});

test('other multiple merchandise moves to selling; singles and explicit work stages stay intact; office equipment excluded',()=>{
 const rows=[r('multiple',{quantity:8,categoryIds:[]}),r('single',{quantity:1,categoryIds:[]}),r('office',{quantity:59,categoryIds:['8','4']}),r('repair',{categoryIds:['0']}),r('photo',{categoryIds:['1']}),r('listing',{categoryIds:['2']}),r('sold',{quantity:5,categoryIds:['5']}),r('deleted',{quantity:3,categoryIds:[],deletedAt:'2026-12-01'})];
 const before=JSON.stringify(rows),v=calc(rows);
 assert.deepEqual([v.total,v.quantity,v.count],[15000,15,5]);
 assert.deepEqual(v.groups.map(g=>[g.key,g.quantity]),[['repair',2],['photo',2],['listing',2],['selling',8],['hold',0],['coordination',0],['wholesale',0],['other',1]]);
 assert.equal(v.groups.reduce((sum,g)=>sum+g.amount,0),v.total);
 assert.equal(v.groups.reduce((sum,g)=>sum+g.quantity,0),v.quantity);
 assert.equal(JSON.stringify(rows),before);
});
test('unpaid excluded even with active categories; sale date alone retains stock',()=>{const v=calc([r('a',{categoryIds:['3','7']}),r('b',{saleEndDate:'2026-11-13'}),r('c',{categoryIds:['13','15']})]);assert.equal(v.total,2000);assert.equal(v.quantity,2);assert.equal(v.issueCount,0);});
test('split inventory adds remaining units, not sold child',()=>{assert.equal(calc([r('parent',{quantity:3}),r('child',{quantity:1,categoryIds:['5'],saleEndDate:'2026-11-13'})]).total,3000);});
test('zero cost is valid, absent cost is missing, zero quantity has no contribution',()=>{const v=calc([r('a',{purchasePrice:0}),r('b',{purchasePrice:null}),r('c',{quantity:0})]);assert.equal(v.total,0);assert.equal(v.unpricedCount,1);assert.equal(v.quantity,4);assert.equal(v.count,2);});
test('invalid quantity and price do not poison totals',()=>{const v=calc([r('a',{quantity:-1}),r('b',{purchasePrice:-1}),r('c',{quantity:1.5})]);assert.equal(v.total,0);assert.equal(v.issueCount,3);});
test('conflicting workflow statuses counted once at earliest stage',()=>{const v=calc([r('a',{categoryIds:['0','3']})]);assert.equal(v.total,2000);assert.equal(v.groups[0].amount,2000);assert.equal(v.issueCount,1);});
test('requested category aliases aggregate without changing inventory',()=>{const rows=[r('a',{categoryIds:['9']}),r('b',{categoryIds:['10']}),r('c',{categoryIds:['11']}),r('d',{categoryIds:['12']}),r('e',{categoryIds:['14']})];const before=JSON.stringify(rows);const v=calc(rows);assert.deepEqual(v.groups.map(g=>g.amount),[0,0,2000,6000,2000,0,0,0]);assert.deepEqual(v.groups.map(g=>g.label),['補修待ち','撮影待ち','出品待ち','販売中','保留','リース/コーディネート','業者間','その他']);assert.equal(JSON.stringify(rows),before);});
test('wholesale has its own share and is never double counted',()=>{const v=calc([r('a',{categoryIds:['13','3','13']}),r('b',{categoryIds:['13','11']})]);assert.equal(v.total,4000);assert.equal(v.quantity,4);assert.equal(v.groups.find(g=>g.key==='wholesale')!.amount,4000);assert.equal(v.groups[3].quantity,0);});
test('closed labels always override active labels; exact labels only',()=>{for(let i=17;i<=23;i++){assert.equal(calc([r(String(i),{categoryIds:['3',String(i)]})]).quantity,0);} const value=buildInventoryValue([r('similar',{categoryIds:['x']})],[{id:'x',name:'売り切れ予定'}],'2026-11-13T08:00:00Z');assert.equal(value.total,2000);});
test('special-purpose precedence and all other unexcluded categories preserve sums',()=>{const v=calc([r('hold',{categoryIds:['9','0','3']}),r('coord',{categoryIds:['16','9','3']}),r('wholesale',{categoryIds:['13','16','9','3']}),r('unmapped',{categoryIds:['missing']}),r('empty',{categoryIds:[]})]); assert.equal(v.total,10000);assert.equal(v.quantity,10);for(const key of ['hold','coordination','wholesale'])assert.equal(v.groups.find(g=>g.key===key)!.quantity,2);assert.equal(v.groups.find(g=>g.key==='selling')!.quantity,4);assert.equal(v.groups.find(g=>g.key==='other')!.quantity,0);assert.equal(v.groups.reduce((n,g)=>n+g.amount,0),v.total);assert.equal(v.groups.reduce((n,g)=>n+g.quantity,0),v.quantity);});
test('quantity chart uses units, includes unpriced units and differs from money share',()=>{const v=calc([r('a',{quantity:1,purchasePrice:9000,categoryIds:['0']}),r('b',{quantity:9,purchasePrice:1000,categoryIds:['3']}),r('c',{quantity:10,purchasePrice:null,categoryIds:['1']})]);const money=donutSegments(v.groups);const units=donutSegments(v.groups,'quantity');assert.equal(v.count,3);assert.equal(v.quantity,20);assert.equal(money.find(g=>g.key==='repair')!.length,50);assert.equal(units.find(g=>g.key==='repair')!.length,5);assert.equal(units.find(g=>g.key==='photo')!.length,50);assert.equal(units.reduce((n,g)=>n+g.length,0),100);assert.deepEqual(units.map(g=>g.color),v.groups.filter(g=>g.quantity>0).map(g=>g.color));});
test('empty or zero-price inventory has finite quantity chart and no artificial money share',()=>{const v=calc([r('a',{purchasePrice:0})]);assert.deepEqual(donutSegments(v.groups),[]);assert.equal(donutSegments(v.groups,'quantity')[0].length,100);assert.deepEqual(donutSegments(calc([]).groups,'quantity'),[]);});
test('no freight double addition',()=>{assert.equal(calc([{...r('a'),shippingCost:500} as ValueSource]).total,2000);});
test('duplicate inventory IDs and numeric overflow fail closed',()=>{assert.throws(()=>calc([r('a'),r('a')]));assert.throws(()=>calc([r('a',{purchasePrice:Number.MAX_SAFE_INTEGER})]));});
test('corrupt snapshot and total/group mismatch rejected',()=>{assert.throws(()=>parseInventoryValue('null'));assert.throws(()=>parseInventoryValue(JSON.stringify({...calc([r('a')]),total:1})));});
test('old grouping snapshot cannot masquerade as new chart',()=>{assert.throws(()=>parseInventoryValue(JSON.stringify({...calc([r('a')]),version:2})));});
test('bounded issue detail in incomplete 10x inventory',()=>{const v=calc(Array.from({length:57000},(_,i)=>r(String(i),{purchasePrice:null,name:'長い商品名'.repeat(100)})));assert.equal(v.issueCount,57000);assert.equal(v.issues.length,50);assert.ok(Buffer.byteLength(JSON.stringify(v))<70000);});
// Rename keeps exact grouping, precedence, totals and stored snapshot compatibility.
test('renamed coordination category keeps legacy totals and group identity',()=>{const rows=[r('coord',{categoryIds:['coord','3']}),r('wholesale',{categoryIds:['13','coord']})];const legacy=buildInventoryValue(rows,[...cats,{id:'coord',name:'コーディネート用'}],'2026-12-02T00:00:00Z');const renamed=buildInventoryValue(rows,[...cats,{id:'coord',name:'リース/コーディネート'}],'2026-12-02T00:00:00Z');assert.deepEqual(renamed,legacy);assert.equal(renamed.groups.find(g=>g.key==='coordination')!.amount,2000);assert.equal(renamed.groups.find(g=>g.key==='wholesale')!.amount,2000);assert.equal(renamed.total,4000);const oldSnapshot={...legacy,groups:legacy.groups.map(g=>g.key==='coordination'?{...g,label:'コーディネート用'}:g)};assert.deepEqual(parseInventoryValue(JSON.stringify(oldSnapshot)),renamed);});
const bench=Array.from({length:5700},(_,i)=>r(String(i),{categoryIds:[String(i%4)],purchasePrice:i+1000}));
const times=Array.from({length:1000},()=>{const t=performance.now();calc(bench);return performance.now()-t;}).sort((a,b)=>a-b);
const perf={cases,rows:bench.length,runs:times.length,p50:times[499],p95:times[949],p99:times[989]};
fs.mkdirSync('artifacts/inventory-value',{recursive:true});fs.writeFileSync('artifacts/inventory-value/unit-results.json',JSON.stringify(perf,null,2));console.log(perf);
if(fs.existsSync('artifacts/inventory-source.json')){
 const live=JSON.parse(fs.readFileSync('artifacts/inventory-source.json','utf8'));
 const v=buildInventoryValue(live.rows,live.categories,new Date().toISOString());
 fs.writeFileSync('artifacts/inventory-value/audited-value.json',JSON.stringify(v,null,2));
 console.log(JSON.stringify({total:v.total,quantity:v.quantity,count:v.count,groups:v.groups,unpriced:v.unpricedCount,issues:v.issues.map(i=>({sku:i.sku,reason:i.reason}))},null,2));
}
