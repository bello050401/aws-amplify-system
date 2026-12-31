import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validReadback,ownerToken,ownerConfirmed} from './saleOwner';
import type {SaleOfficeRecord} from '../saleCandidates/officeWorkflow';
const fixture=()=>({candidateId:'order',factsHash:'hash',guards:[{version:'1',table:'inventory',id:'sku',field:'updatedAt'}],facts:{ownerRequired:true,saleComplete:true,channel:'BASE',sourceListing:'123',sourceId:'sku',soldId:'sku',available:0,ecState:'COMPLETE',zaicoState:'VERIFIED',amountEvidence:{matches:true},issues:[],pending:[],zaicoComparison:[{inventoryId:'sku',quantityMatches:true,nameMatches:true,categoryMatches:true,localQuantity:1,zaicoQuantity:1}],targets:[{channel:'YAHOO',listing:'a123',operation:'STOP'}]}} as unknown as SaleOfficeRecord);
const proof='BASE=123@KEEP,YAHOO=a123@OFF';
test('requires sold page and exact counterpart',()=>{
 const r=fixture();assert.ok(validReadback(r,proof));
 for(const bad of [proof.replace('KEEP','OFF'),proof.replace('a123','b456'),'BASE=123@KEEP'])assert.ok(!validReadback(r,bad));
 r.facts.targets![0].channel='BASE';assert.ok(!validReadback(r,proof.replace('YAHOO','BASE')));
});
test('remaining stock forbids stop and verifies actual target',()=>{
 const r=fixture();r.facts.available=2;assert.ok(!validReadback(r,proof));
 Object.assign(r.facts.targets![0],{operation:'STOCK',quantity:1});assert.ok(validReadback(r,proof.replace('OFF','1')));
 assert.ok(!validReadback(r,proof.replace('OFF','2')));
});
test('missing ZAICO, payment or amount proof blocks closure',()=>{
 for(const change of [{zaicoComparison:[]},{waitingPayment:true},{amountEvidence:undefined},{issues:['EC']},{pending:['ZAICO']},{available:undefined}]){
 const r=fixture();Object.assign(r.facts,change);assert.ok(!validReadback(r,proof));}
});
test('device, task, config and inventory version must match',()=>{
 const r=fixture(),d={candidateId:'order',taskId:'task',device:'pc',config:1,action:'CONFIRM',at:'now',token:ownerToken(r),proof};
 assert.ok(ownerConfirmed(r,'task',d,'pc',1));
 assert.ok(!ownerConfirmed(r,'other',d,'pc',1));assert.ok(!ownerConfirmed(r,'task',d,'pc',2));assert.ok(!ownerConfirmed(r,'task',d,'other',1));
 r.guards![0].version='2';assert.ok(!ownerConfirmed(r,'task',d,'pc',1));
});
