import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {PDFDocument} from 'pdf-lib';
import {wholesaleListItem,wholesaleListSelection} from './wholesaleList';
import {createWholesaleListPdf} from './wholesaleListPdf';
const categories={stages:new Map([['trade','listing' as const]]),excluded:new Set(['sold'])};
const stock={id:'unlinked-child',name:'【業者間】日本語の椅子',quantity:2,categoryIds:['trade'],sku:'A-123',purchasePrice:999999,supplier:'PRIVATE SUPPLIER',notes:'PRIVATE NOTE',images:[{storageKey:'inventory/child/top.jpg',sortOrder:0,isPrimary:true}]};
test('positive wholesale child DTO is public-only; all closed stock excluded',()=>{
 const item=wholesaleListItem(stock,categories)!;assert.equal(item.name,'日本語の椅子');assert.equal(item.quantity,2);assert.equal(item.imageUrl,'/api/inventory/partner-catalog/wholesale/image?id=unlinked-child');
 assert.deepEqual(Object.keys(item).sort(),['id','name','managementNumber','quantity','dimensions','imageUrl'].sort());assert.doesNotMatch(JSON.stringify(item),/999999|PRIVATE/);
 for(const change of [{quantity:0},{quantity:-1},{quantity:1.5},{deletedAt:'now'},{isDeleted:true},{saleEndDate:'now'},{soldAt:'now'},{mergedIntoId:'x'},{outboundBatchId:'x'},{categoryIds:['trade','sold']},{categoryIds:['selling']}])assert.equal(wholesaleListItem({...stock,...change},categories),null);
});
test('empty, duplicate, oversized, malformed selection rejected; selected-only retained',()=>{for(const ids of [[],['a','a'],Array.from({length:101},(_,i)=>'i'+i),['../evil']])assert.throws(()=>wholesaleListSelection({ids}));assert.deepEqual(wholesaleListSelection({ids:['only-selected']}),['only-selected']);});
test('portable Japanese multipage PDF embeds actual PNG bytes, fallback, long title and unit',async()=>{
 const item=wholesaleListItem(stock,categories)!;
 const items=Array.from({length:11},(_,i)=>({...item,id:'pdf-'+i,name:i===0?'日本語の長い商品名・椅子と家具'.repeat(20).slice(0,240):`写真付き商品 ${i+1}`,managementNumber:i===0?'管理番号'.repeat(20):'A-'+i,quantity:i+1}));
 const photo=await readFile('public/bello-system-icon.png');const calls:string[]=[];
 const bytes=await createWholesaleListPdf(items,async id=>{calls.push(id);if(id==='pdf-2')throw Error('missing');return id==='pdf-1'?null:photo;});
 assert.deepEqual(calls,items.map(i=>i.id));const pdf=await PDFDocument.load(bytes);assert.equal(pdf.getPageCount(),3);assert.equal(pdf.getTitle(),'BELLO 業者間商品リスト');
 await mkdir('artifacts/wholesale-share',{recursive:true});await writeFile('artifacts/wholesale-share/wholesale-list-fixture.pdf',bytes);assert.ok(bytes.length>30000);
 await assert.rejects(createWholesaleListPdf([],async()=>null));
});
