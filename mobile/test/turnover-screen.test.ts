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
 vm.runInNewContext(compiled+'\nexports.panels={History,Stock,Overview,Validation};',{exports,AbortController,require:(name:string)=>name==='react'?hooks:name==='react-native'?{...native,StyleSheet:{create:(v:any)=>v}}:{colors:{border:'#ddd',text:'#222'}}});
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
 const data={history:{groups:[{category:'ソファ'}],monthlySaleDurationExclusions:{missingEndUnits:4,missingEndRecords:3},monthlySaleDurations:[{month:'2026-11',...duration,channels:{wholesale:{...duration,meanDays:12}},categories:{'ソファ':{...duration,meanDays:22,channels:{retail:{...duration,meanDays:15}}}}}]}};
 assert.match(text(expand(ui.panel('History',data))),/30日/);assert.match(text(expand(ui.panel('History',data))),/未算出/);
 let tree=ui.panel('History',data);nodes(tree).find(n=>n.props.label==='カテゴリー')!.props.onChange('ソファ');
 assert.match(text(expand(ui.panel('History',data))),/22日/);
 tree=ui.panel('History',data);nodes(tree).find(n=>n.props.label==='成約チャネル')!.props.onChange('retail');
 assert.match(text(expand(ui.panel('History',data))),/15日/);
});
test('stock native search normalizes fullwidth IDs and expands both same-time horizons',()=>{
 const ui=harness(),comparisons=[1,3].map(months=>({months,holdExpected:100,replacementExpected:200,delta:100,holdTerminalNet:50,replacementTerminalNet:null,incrementalPurchasedQty:1,funding:'shortfall',conditional:true,assumptions:['費用欠損']}));
 const data={simulation:{candidates:[{id:'ABC-123',name:'ソファ',brand:'BELLO',category:'ソファ',quantity:1,cost:100,currentPrice:200,comparisons},{id:'OTHER',name:'テーブル',category:'テーブル',quantity:1,comparisons:[]}]}};
 let tree=ui.panel('Stock',data);nodes(tree).find(n=>n.type==='TextInput')!.props.onChangeText('ＡＢＣ');
 tree=ui.panel('Stock',data);assert.doesNotMatch(text(expand(tree)),/テーブル/);
 nodes(tree).find(n=>n.props.label==='1か月・3か月のA/B比較を見る：ソファ')!.props.onPress();
 const detail=text(expand(ui.panel('Stock',data)));assert.match(detail,/1\s*か月後の比較/);assert.match(detail,/3\s*か月後の比較/);assert.match(detail,/追加資金が必要/);assert.match(detail,/費用欠損/);assert.match(detail,/未算出/);
});
test('policy picker preserves baseline and all twelve deadlines; accounting null is disclosed separately from adjusted return',()=>{
 const ui=harness(),metrics={operatingProfit:null,economicContribution:200,revenue:300,contribution:250,funding:'shortfall',cashShortfall:50};
 const data={settings:{months:12},simulation:{optimizationBasis:'economicContribution',baseline:{metrics:{...metrics,economicContribution:100}},optimized:{metrics,thresholds:{'ソファ':3}},scenarios:Array.from({length:12},(_,i)=>({threshold:i+1,metrics})),notes:['月末の資金を確認'],missingCosts:['配送費']}};
 let tree=ui.panel('Overview',data);const choice=nodes(tree).find(n=>n.props.label==='比較する運用')!;assert.equal(choice.props.choices.length,14);assert.equal(choice.props.choices[1].label,'従来運用');assert.equal(choice.props.choices[13].label,'12か月で業者間販売');
 const content=text(expand(tree));assert.match(content,/期末価値調整後の判明費用控除後利益/);assert.match(content,/会計上の営業利益/);assert.match(content,/営業利益は未算出/);assert.match(content,/追加の資金手当て/);assert.match(content,/配送費/);
 choice.props.onChange('12');tree=ui.panel('Overview',data);assert.equal(nodes(tree).find(n=>n.props.label==='比較する運用')!.props.value,'12');
});
