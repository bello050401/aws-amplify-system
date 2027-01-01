import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';

const compiled=ts.transpileModule(readFileSync(new URL('../src/ui/SalesScreen.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;
type Node=React.ReactElement<any>;
function nodes(value:any):Node[]{if(Array.isArray(value))return value.flatMap(nodes);if(!React.isValidElement(value))return [];return [value,...nodes((value.props as any).children)];}
function text(value:any):string {if(value==null||typeof value==='boolean')return '';if(Array.isArray(value))return value.map(text).join(' ');if(React.isValidElement(value))return text((value.props as any).children);return String(value);}
function harness(){
  const slots:any[]=[],effects:{deps:any[];cleanup?:()=>void}[]=[];let cursor=0,ec=0;const pending:(()=>void)[]=[];
  const hooks={__esModule:true,default:React,useState:(initial:any)=>{const id=cursor++;if(!(id in slots))slots[id]=typeof initial==='function'?initial():initial;return [slots[id],(value:any)=>{slots[id]=typeof value==='function'?value(slots[id]):value;}];},useRef:(initial:any)=>{const id=cursor++;return slots[id]??(slots[id]={current:initial});},useEffect:(effect:()=>undefined|(()=>void),deps:any[])=>{const id=ec++,old=effects[id];if(!old||deps.some((d,i)=>d!==old.deps[i]))pending.push(()=>{old?.cleanup?.();effects[id]={deps,cleanup:effect()};});}};
  const exports:any={},native=Object.fromEntries(['ActivityIndicator','Modal','Pressable','ScrollView','Text','View'].map(n=>[n,n]));
  vm.runInNewContext(compiled+'\nexports.Summary=SalesSummaryScreen;',{
    exports,AbortController,require:(name:string)=>name==='react'?hooks:name==='react-native'?{...native,StyleSheet:{create:(v:any)=>v}}:name.endsWith('/sales')?{
      nowInJst:()=>({year:2026,month:12}),formatJstDateTime:(v:string)=>v,
      shiftYearMonth:(year:number,month:number,delta:number)=>{const day=new Date(Date.UTC(year,month-1+delta,1));return {year:day.getUTCFullYear(),month:day.getUTCMonth()+1};},
    }:name.endsWith('/disposalSummary')?{disposalSummaryLabel:()=>''}:{colors:{blue:'#00f',danger:'#f00'}},
  });
  return {render:(props:any)=>{cursor=0;ec=0;const result=exports.Summary(props);pending.splice(0).forEach(fn=>fn());return result;},dispose:()=>effects.forEach(e=>e.cleanup?.())};
}
const flush=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
const baseProps={offline:false,onOpen:()=>{},legacyMonth:{year:2026,month:12},onLegacyMonthChange:()=>{},analysisState:{tab:'sales'},onAnalysisChange:()=>{}};
const response=(pendingPaymentSummary:any,month=12,status='ok')=>({view:{pendingPaymentSummary,year:2026,month,status,totals:{totalSales:100,totalCost:40,totalProfit:60,costRate:40,totalShipping:0,count:1,averageSalePrice:100},aggregateRebuiltAt:'2026-12-15T00:00:00Z',trend:[]},forecast:null,forecastUnavailable:false});
const pendingTile=(tree:any)=>nodes(tree).find(n=>n.type==='View'&&Array.isArray(n.props.children)&&n.props.children[0]?.props?.children==='入金待ち');

test('full-width unpaid tile shows current registered-price subtotal and discloses missing prices',async()=>{
  const ui=harness(),props={...baseProps,load:async()=>({...response({count:5,totalSales:42350,unknownPriceCount:1}),combined:42450})};
  ui.render(props);await flush();const tree=ui.render(props),tile=pendingTile(tree);
  assert.ok(tile);assert.match(text(tile),/入金待ち ¥42,350 価格未登録1件/);assert.match(text(tree),/売上＋未入金 ¥42,450/);
  const group=nodes(tree).find(n=>n.props.children===tile);
  assert.ok(group);assert.equal(nodes(group).filter(n=>n.type==='View').length,2);assert.doesNotMatch(text(tree),/送料（参考）/);
  assert.match(text(tree),/入金待ち（全期間）/);ui.dispose();
});

test('current pending amount remains available for missing historical month; zero, unpriced and unaggregated differ',async()=>{
  for(const [pending,expected] of [
    [{count:0,totalSales:0,unknownPriceCount:0},/入金待ち ¥0/],
    [{count:2,totalSales:0,unknownPriceCount:2},/入金待ち — 価格未登録2件/],
    [null,/入金待ち — 未集計/],
    [undefined,/入金待ち — 未集計/],
    [{count:1,totalSales:30000,unknownPriceCount:0},/入金待ち ¥30,000/],
  ] as const){
    const ui=harness(),props={...baseProps,legacyMonth:{year:2026,month:11},load:async()=>response(pending,11,'missing')};
    ui.render(props);await flush();const tree=ui.render(props);assert.match(text(pendingTile(tree)),expected);
    assert.match(text(tree),/この月は未集計/);assert.match(text(tree),/入金待ち（全期間）/);ui.dispose();
  }
});

test('month change/loading, failed reads and offline never expose previous pending values',async()=>{
  const ui=harness();let resolve!:(v:any)=>void;
  const load=(year:number,month:number)=>month===12?Promise.resolve(response({count:1,totalSales:30000,unknownPriceCount:0})):new Promise<any>(r=>{resolve=r;});
  const props={...baseProps,load};ui.render(props);await flush();assert.match(text(pendingTile(ui.render(props))),/¥30,000/);
  const next={...props,legacyMonth:{year:2026,month:11}};
  assert.equal(pendingTile(ui.render(next)),undefined);assert.ok(nodes(ui.render(next)).some(n=>n.props.accessibilityLabel==='売上を読み込み中'));
  ui.render({...next,offline:true});resolve(response({count:1,totalSales:999999,unknownPriceCount:0},11));await flush();
  const offline=ui.render({...next,offline:true});assert.equal(pendingTile(offline),undefined);assert.match(text(offline),/圏外/);ui.dispose();
  const failed=harness(),failedProps={...baseProps,load:async()=>{throw Error('private details');}};
  failed.render(failedProps);await flush();const tree=failed.render(failedProps);
  assert.equal(pendingTile(tree),undefined);assert.match(text(tree),/売上を取得できませんでした/);assert.doesNotMatch(text(tree),/private details/);failed.dispose();
});
