import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';
import {turnoverSession} from '../src/runtime/turnoverReport';

const compiled=ts.transpileModule(readFileSync(new URL('../src/ui/TurnoverScreen.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;
type Node=React.ReactElement<any>;
function nodes(value:any):Node[]{if(Array.isArray(value))return value.flatMap(nodes);if(!React.isValidElement(value))return [];return [value,...nodes((value.props as any).children)];}
function text(value:any):string {if(value==null||typeof value==='boolean')return '';if(Array.isArray(value))return value.map(text).join(' ');if(React.isValidElement(value))return text((value.props as any).children);return String(value);}
function harness(){
 const slots:any[]=[],effects:{deps:any[];cleanup?:()=>void}[]=[];let cursor=0,ec=0;const pending:(()=>void)[]=[];
 const hooks={__esModule:true,default:React,useState:(initial:any)=>{const id=cursor++;if(!(id in slots))slots[id]=typeof initial==='function'?initial():initial;return [slots[id],(value:any)=>{slots[id]=typeof value==='function'?value(slots[id]):value;}];},useRef:(initial:any)=>{const id=cursor++;return slots[id]??(slots[id]={current:initial});},useEffect:(effect:()=>undefined|(()=>void),deps:any[])=>{const id=ec++,old=effects[id];if(!old||deps.some((d,i)=>d!==old.deps[i])){pending.push(()=>{old?.cleanup?.();effects[id]={deps,cleanup:effect()};});}}};
 const exports:any={};
 const native=Object.fromEntries(['ActivityIndicator','Modal','Pressable','ScrollView','Text','TextInput','View'].map(n=>[n,n]));
 vm.runInNewContext(compiled+'\nexports.panels={History,Categories,Stock,Validation};',{exports,AbortController,require:(name:string)=>name==='react'?hooks:name==='react-native'?{...native,StyleSheet:{create:(v:any)=>v}}:{colors:{border:'#ddd',text:'#222'}}});
 return {render:(props:any)=>{cursor=0;ec=0;const result=exports.TurnoverScreen(props);pending.splice(0).forEach(fn=>fn());return result;},panel:(name:string,report:any)=>{cursor=0;ec=0;return exports.panels[name]({report});},dispose:()=>effects.forEach(e=>e.cleanup?.()),exports,slots};
}
const flush=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
const report=(asOf:string)=>({asOf,settings:{months:12},history:{},simulation:{}});
test('native read displays loading, retries, keeps explicit stale result and hides changed account port immediately',async()=>{
 const ui=harness();let count=0;const load=async()=>{count++;if(count===2)throw Error('private server details');return report('2026-12-15');};const props={load,offline:false};
 assert.match(text(ui.render(props)),/読み込んでいます/);await flush();
 assert.ok(nodes(ui.render(props)).some(n=>n.props.report?.asOf==='2026-12-15'));
 const tree=ui.render(props);const retry=nodes(tree).find(n=>typeof n.type==='function'&&n.props.label==='分析を再読み込み');assert.ok(retry);retry.props.onPress();ui.render(props);await flush();
 const stale=text(ui.render(props));assert.match(stale,/取得できませんでした/);assert.match(stale,/前回取得/);assert.doesNotMatch(stale,/private server details/);
 const switched=ui.render({load:()=>new Promise(()=>{}),offline:false});assert.ok(!nodes(switched).some(n=>n.props.report?.asOf==='2026-12-15'));ui.dispose();
});
test('offline skips read; unmount aborts read and ignores late result',async()=>{
 const ui=harness();let calls=0,signal:AbortSignal|undefined,resolve!:(v:any)=>void;
 const load=(s?:AbortSignal)=>{calls++;signal=s;return new Promise<any>(r=>{resolve=r;});};
 assert.match(text(ui.render({load,offline:true})),/圏外/);assert.equal(calls,0);
 ui.render({load,offline:false});assert.equal(calls,1);ui.dispose();assert.equal(signal?.aborted,true);resolve(report('PRIVATE'));await flush();assert.equal(ui.slots[0].data,null);
});
test('permission denial clears previously loaded analysis even before parent access refresh',async()=>{
 const ui=harness();let count=0;const load=async()=>{if(++count===1)return report('PRIVATE');throw Object.assign(new Error('private details'),{name:'TurnoverAccessError'});};const props={load,offline:false};
 ui.render(props);await flush();let tree=ui.render(props);assert.ok(nodes(tree).some(n=>n.props.report?.asOf==='PRIVATE'));
 nodes(tree).find(n=>n.props.label==='分析を再読み込み')!.props.onPress();ui.render(props);await flush();tree=ui.render(props);assert.equal(ui.slots[0].data,null);assert.ok(!nodes(tree).some(n=>n.props.report));assert.match(text(tree),/閲覧権限を確認できません/);assert.doesNotMatch(text(tree),/前回取得|private details/);ui.dispose();
});

test('expired authentication refresh clears the previous report instead of showing it stale',async()=>{
 const ui=harness();let count=0;
 const load=async()=>{if(++count===1)return report('PRIVATE');return turnoverSession(async()=>{throw new Error('private authentication details');});};
 const props={load,offline:false};
 ui.render(props);await flush();const tree=ui.render(props);
 nodes(tree).find(n=>n.props.label==='分析を再読み込み')!.props.onPress();ui.render(props);await flush();
 const denied=ui.render(props);assert.equal(ui.slots[0].data,null);assert.ok(!nodes(denied).some(n=>n.props.report));
 assert.match(text(denied),/閲覧権限を確認できません/);assert.doesNotMatch(text(denied),/前回取得|private authentication/);ui.dispose();
});

function expand(value:any):any {if(Array.isArray(value))return value.map(expand);if(!React.isValidElement(value))return value;const element=value as Node;if(typeof element.type==='function'&&!['Choice'].includes(element.type.name))return expand((element.type as any)(element.props));return React.cloneElement(element,{},expand(element.props.children));}
test('monthly native cards switch category and channel without treating missing durations as zero',()=>{
 const ui=harness(),duration={recordCount:2,units:3,datedUnits:2,meanDays:30,medianDays:null,missingStartUnits:1,invalidDateUnits:0};
 const data={asOf:'2026-12-15',history:{groups:[{category:'ソファ'}],monthlySaleDurationExclusions:{missingEndUnits:4,missingEndRecords:3},monthlySaleDurations:[{month:'2026-11',...duration,channels:{wholesale:{...duration,meanDays:12}},categories:{'ソファ':{...duration,meanDays:22,channels:{retail:{...duration,meanDays:15}}}}}]}};
 assert.match(text(expand(ui.panel('History',data))),/30日/);assert.match(text(expand(ui.panel('History',data))),/未算出/);
 let tree=ui.panel('History',data);nodes(tree).find(n=>n.props.accessibilityLabel==='絞り込み')!.props.onPress();tree=ui.panel('History',data);nodes(tree).find(n=>n.props.label==='カテゴリー')!.props.onChange('ソファ');
 assert.match(text(expand(ui.panel('History',data))),/22日/);
 tree=ui.panel('History',data);nodes(tree).find(n=>n.props.label==='成約チャネル')!.props.onChange('retail');
 assert.match(text(expand(ui.panel('History',data))),/15日/);
});
test('stock native search normalizes fullwidth IDs and shows actual item facts without forecasts',()=>{
 const ui=harness();
 const data={simulation:{stockTotal:2,candidates:[{id:'ABC-123',name:'ソファ',brand:'BELLO',category:'ソファ',quantity:1,cost:100,currentPrice:200,ageMonths:4,saleAgeMonths:null,delta:-99999},{id:'OTHER',name:'テーブル',category:'テーブル',quantity:1}]}};
 let tree=ui.panel('Stock',data);nodes(tree).find(n=>n.type==='TextInput')!.props.onChangeText('ＡＢＣ');
 tree=ui.panel('Stock',data);const detail=text(expand(tree));assert.doesNotMatch(detail,/テーブル|A\/B|期末|差額|入れ替える|99999/);assert.match(detail,/仕入原価/);assert.match(detail,/¥100/);assert.match(detail,/現在の販売価格/);assert.match(detail,/4か月/);assert.match(detail,/未記録/);
});

test('default tab is sales duration and category results are separate with no policy comparison',async()=>{
 const ui=harness(),data={asOf:'2026-12-15',history:{},simulation:{}};const props={load:async()=>data,offline:false};
 ui.render(props);await flush();let tree=ui.render(props);
 assert.equal(nodes(tree).find(n=>n.props.accessibilityLabel==='販売期間')!.props.accessibilityState.selected,true);
 assert.ok(nodes(tree).some(n=>typeof n.type==='function'&&n.type.name==='History'));
 assert.ok(!nodes(tree).some(n=>typeof n.type==='function'&&n.type.name==='Categories'));
 assert.doesNotMatch(text(tree),/運用比較|A\/B|試算条件/);
 nodes(tree).find(n=>n.props.accessibilityLabel==='カテゴリー実績')!.props.onPress();tree=ui.render(props);
 assert.ok(nodes(tree).some(n=>typeof n.type==='function'&&n.type.name==='Categories'));
 assert.ok(!nodes(tree).some(n=>typeof n.type==='function'&&n.type.name==='History'));ui.dispose();
});

test('monthly cards show purchase-only months, category filters and complete versus partial purchase costs',()=>{
 const ui=harness();const data={asOf:'2026-10-15',history:{groups:[],monthlySaleDurations:[],monthlySaleDurationExclusions:{missingEndUnits:0},monthlyPurchases:[{month:'2026-10',recordCount:2,units:3,totalCost:null,knownCost:12000,missingCostUnits:1,categories:{'未分類':{recordCount:1,units:2,totalCost:12000,knownCost:12000,missingCostUnits:0}}},{month:'2026-09',recordCount:1,units:1,totalCost:0,knownCost:0,missingCostUnits:0,categories:{}}]}};
 let tree=ui.panel('History',data),content=text(expand(tree));assert.match(content,/2026-10/);assert.match(content,/2026-09/);assert.match(content,/10\/15まで/);assert.match(content,/¥12,000/);assert.match(content,/合計未算出/);assert.match(content,/¥0/);assert.match(content,/仕入月/);assert.ok(!nodes(tree).some(n=>n.props.label==='カテゴリー'));assert.match(content,/中央値は販売日数を短い順に並べた真ん中の値/);nodes(tree).find(n=>n.props.accessibilityLabel==='絞り込み')!.props.onPress();tree=ui.panel('History',data);assert.match(text(expand(tree)),/成約チャネルの絞り込みには連動しません/);
 const category=nodes(tree).find(n=>n.props.label==='カテゴリー')!;assert.ok(category.props.choices.some((c:any)=>c.key==='未分類'));category.props.onChange('未分類');
 content=text(expand(ui.panel('History',data)));assert.match(content,/¥12,000/);assert.doesNotMatch(content,/2026-09|原価判明分/);
});

test('category cards use direct duration aggregation and omit unavailable net profit',()=>{
 const ui=harness(),data={history:{groups:[{category:'ソファ',totalNetProfit:null}],categorySaleDurations:{'ソファ':{meanDays:130.4,medianDays:94,units:138,datedUnits:109},'未分類':{meanDays:0,medianDays:0,units:1,datedUnits:1}}}};
 const content=text(expand(ui.panel('Categories',data)));assert.match(content,/130.4日/);assert.match(content,/94日/);assert.match(content,/138点.*109点/);assert.match(content,/約.*4.3か月/);assert.match(content,/未分類/);assert.doesNotMatch(content,/実質商品利益計/);
});

test('phone landing puts tabs and results before footer actions, omits long intro and timestamp',async()=>{
 const ui=harness(),props={load:async()=>({asOf:'2026-12-15',generatedAt:'2026-12-15T03:44:59Z',history:{},simulation:{}}),offline:false,openDetails:async()=>{}};
 ui.render(props);await flush();const tree=ui.render(props),all=nodes(tree);
 const resultIndex=all.findIndex(n=>typeof n.type==='function'&&n.type.name==='History'),retryIndex=all.findIndex(n=>n.props.label==='分析を再読み込み'),detailIndex=all.findIndex(n=>n.props.label==='小売期限・販売実績の詳細を開く');
 assert.ok(resultIndex>0&&retryIndex>resultIndex&&detailIndex>resultIndex);assert.equal(all.filter(n=>n.props.accessibilityLabel==='販売期間').length,1);assert.doesNotMatch(text(tree),/T03:44|販売開始から成約までの期間/);ui.dispose();
});
