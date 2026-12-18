import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildInventoryValue,parseInventoryValue} from '../inventoryValue';
import {workflowComparison} from './workflowComparison';
const categories=[{id:'r',name:'補修待ち'},{id:'p',name:'撮影待ち'}];
const build=()=>buildInventoryValue([
 {id:'1',sku:' A ',quantity:2,purchasePrice:100,categoryId:'r'},
 {id:'2',sku:'A',quantity:3,purchasePrice:100,categoryId:'p'},
 {id:'3',sku:'B',quantity:1,purchasePrice:100,categoryId:'r'},
],categories,'2026-12-18T00:00:00Z');
test('distinct trimmed SKU counts preserve quantity and overlapping workflow scopes',()=>{
 const value=build();assert.equal(value.quantity,6);assert.equal(value.skuCount,2);
 assert.equal(value.groups.find(g=>g.key==='repair')!.skuCount,2);
 assert.equal(value.groups.find(g=>g.key==='photo')!.skuCount,1);
 assert.equal(value.unknownSkuRecords,0);
});
test('missing SKU records stay separate and excluded/zero records do not count',()=>{
 const value=buildInventoryValue([{id:'1',sku:' ',quantity:4},{id:'2',sku:'X',quantity:0},{id:'3',sku:'Y',quantity:1,deletedAt:'2026-01-01'}],[], '2026-12-18T00:00:00Z');
 assert.equal(value.quantity,4);assert.equal(value.skuCount,0);assert.equal(value.unknownSkuRecords,1);
 assert.equal(value.groups.find(g=>g.key==='selling')!.unknownSkuRecords,1);
});
test('parser preserves absent legacy counts and captured zero, rejects malformed counts',()=>{
 const value=build();delete value.skuCount;delete value.unknownSkuRecords;for(const g of value.groups){delete g.skuCount;delete g.unknownSkuRecords;}
 assert.equal(parseInventoryValue(JSON.stringify(value)).skuCount,undefined);
 const zero=buildInventoryValue([],[],value.asOf);assert.equal(parseInventoryValue(JSON.stringify(zero)).skuCount,0);
 for(const field of ['skuCount','unknownSkuRecords'])for(const invalid of [-1,1.5,null,'1']){
 assert.throws(()=>parseInventoryValue(JSON.stringify({...zero,[field]:invalid})));
 assert.throws(()=>parseInventoryValue(JSON.stringify({...zero,groups:zero.groups.map((g,i)=>i?g:{...g,[field]:invalid})})));
 }
});
test('comparison reports signed independent quantities/SKUs and unknown historical capture',()=>{
 const current=build(),prior=build();prior.quantity-=2;prior.skuCount=3;prior.groups[0].quantity-=2;prior.groups[0].skuCount=3;
 const comparison=workflowComparison(current,prior,'amount');assert.equal(comparison.quantityChange,2);assert.equal(comparison.skuChange,-1);
 assert.equal(comparison.rows[0].quantityChange,2);assert.equal(comparison.rows[0].skuChange,-1);
 delete prior.skuCount;delete prior.groups[0].skuCount;
 const legacy=workflowComparison(current,prior,'amount');assert.equal(legacy.skuChange,null);assert.equal(legacy.rows[0].prior.skuCount,null);assert.equal(legacy.rows[0].skuChange,null);
 prior.version=2;assert.equal(workflowComparison(current,prior,'amount').quantityChange,null);
});

import {createFixtures} from './fixtures';
test('fixture SKU counts agree with captured summary and category dimensions',async()=>{
 const current=await createFixtures('comparison').ports.load({target:'inventory'});
 assert.equal(current.status,'ok');if(current.status!=='ok')return;
 assert.equal(current.inventoryValue.skuCount,current.summary.skus);
 assert.equal(current.inventoryValue.groups.find(g=>g.key==='photo')!.skuCount,1);
 for(const category of current.summary.dimensions.category??[]){
  assert.equal(category.skus,current.summary.dimensions.skuCategory?.find(g=>g.key===category.key)?.skus??0);
 }
 const old=await createFixtures('comparison-legacy').ports.load({target:'inventory',daily:'2026-10-31'});
 assert.equal(old.status,'ok');if(old.status!=='ok')return;
 assert.equal(old.inventoryValue.skuCount,undefined);assert.equal(old.summary.skus,undefined);
 assert.ok(old.inventoryValue.groups.every(g=>g.skuCount===undefined));
 assert.ok(old.summary.dimensions.category?.every(g=>g.skus===undefined));
 assert.equal(workflowComparison(current.inventoryValue,old.inventoryValue,'amount').skuChange,null);
});

import {buildAnalysis} from '../analysis/aggregate';
import {queryAnalysis} from '../analysis/query';
import {fixtureInventory,analysisFixtureWorkflow} from '../analysis/fixtures';
test('old header recovers only global captured SKU identities without mutating groups',()=>{
 const build=buildAnalysis([fixtureInventory('a',2,100,{sku:'A'}),fixtureInventory('b',3,100,{sku:'A'}),fixtureInventory('c',1,100,{sku:'B'})],analysisFixtureWorkflow,[],'2026-12-18T00:00:00Z','2026-12-18T00:00:00Z');
 delete build.inventoryValue.skuCount;delete build.inventoryValue.unknownSkuRecords;
 for(const group of build.inventoryValue.groups){delete group.skuCount;delete group.unknownSkuRecords;}
 const source=JSON.stringify(build);
 const result=queryAnalysis(build,{target:'inventory'});assert.equal(result.status,'ok');if(result.status!=='ok')return;
 assert.equal(result.inventoryValue.skuCount,2);assert.equal(result.inventoryValue.unknownSkuRecords,0);
 assert.ok(result.inventoryValue.groups.every(group=>group.skuCount===undefined));assert.equal(JSON.stringify(build),source);
 delete build.metadata.inventorySkuVersion;
 const legacy=queryAnalysis(build,{target:'inventory'});assert.equal(legacy.status,'ok');if(legacy.status==='ok')assert.equal(legacy.inventoryValue.skuCount,undefined);
 build.metadata.inventorySkuVersion=1;build.inventoryValue.version=2;
 const old=queryAnalysis(build,{target:'inventory'});assert.equal(old.status,'ok');if(old.status==='ok')assert.equal(old.inventoryValue.skuCount,undefined);
});
