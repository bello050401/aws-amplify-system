import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';
import {readFinanceEnvelope} from '../src/domain/finance';
import * as model from '../../lib/finance/model';
const compiled=ts.transpileModule(readFileSync(new URL('../src/ui/ManagementScreen.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;
function text(v:any):string{if(v==null||typeof v==='boolean')return '';if(Array.isArray(v))return v.map(text).join(' ');if(React.isValidElement(v))return text((v.props as any).children);return String(v);}
function nodes(v:any):React.ReactElement<any>[]{if(Array.isArray(v))return v.flatMap(nodes);if(!React.isValidElement(v))return [];return [v,...nodes((v.props as any).children)];}
function harness(){const states:any[]=[],effects:any[]=[],pending:(()=>void)[]=[];let c=0,e=0;const hooks={__esModule:true,default:React,useState:(initial:any)=>{const i=c++;if(!(i in states))states[i]=typeof initial==='function'?initial():initial;return [states[i],(v:any)=>states[i]=typeof v==='function'?v(states[i]):v];},useEffect:(fn:any,deps:any[])=>{const i=e++,old=effects[i];if(!old||deps.some((d,j)=>d!==old.deps[j]))pending.push(()=>{old?.cleanup?.();effects[i]={deps,cleanup:fn()};});}};const exports:any={};const native=Object.fromEntries(['ActivityIndicator','Pressable','ScrollView','Text','View'].map(n=>[n,n]));vm.runInNewContext(compiled+'\nexports.FinanceScreen=FinanceScreen;',{exports,require:(n:string)=>n==='react'?hooks:n==='react-native'?{...native,Linking:{openURL:()=>{}},StyleSheet:{create:(v:any)=>v}}:n==='react-native-svg'?{__esModule:true,default:'Svg',Line:'Line',Rect:'Rect'}:n.includes('finance/model')?model:{colors:{}}});return {render:(name:string,p:any)=>{c=0;e=0;const tree=exports[name](p);pending.splice(0).forEach(fn=>fn());return tree;},dispose:()=>effects.forEach(e=>e.cleanup?.())};}
const flush=async()=>{for(let i=0;i<10;i++)await Promise.resolve();};
test('finance envelope rejects another owner and malformed/version-mismatched data',()=>{assert.deepEqual(readFinanceEnvelope({owner:'a',version:null,record:null},'a'),{version:null,record:null});assert.throws(()=>readFinanceEnvelope({owner:'b',version:null,record:null},'a'));assert.throws(()=>readFinanceEnvelope({owner:'a',version:'v',record:null},'a'));assert.throws(()=>readFinanceEnvelope({owner:'a',version:'v',record:{version:'x',importedAt:'invalid',importedBy:'a'}},'a'));});
test('management chooser preserves sales child and hides finance without verified port',()=>{const ui=harness(),child=React.createElement('Text',{},'existing sales');let tree=ui.render('ManagementScreen',{offline:false,children:child});assert.doesNotMatch(text(tree),/マネーフォワード/);nodes(tree).find(n=>n.type==='Pressable')!.props.onPress();assert.match(text(ui.render('ManagementScreen',{offline:false,children:child})),/existing sales/);ui.dispose();});
test('finance missing, failure, retry and unmounted late result are explicit',async()=>{const ui=harness();let count=0;const load=async()=>{if(++count===2)throw Error('PRIVATE');return {version:null,record:null};};assert.match(text(ui.render('FinanceScreen',{load})),/読み込み中/);await flush();let tree=ui.render('FinanceScreen',{load});assert.match(text(tree),/未登録/);nodes(tree).find(n=>n.type==='Pressable')!.props.onPress();ui.render('FinanceScreen',{load});await flush();tree=ui.render('FinanceScreen',{load});assert.match(text(tree),/取得できません/);assert.doesNotMatch(text(tree),/PRIVATE/);ui.dispose();const late=harness();let resolve!:(v:any)=>void;late.render('FinanceScreen',{load:()=>new Promise(r=>resolve=r)});late.dispose();resolve({record:null,version:null});await flush();});
test('imported bank and ledger values retain dated provenance and missing history',async()=>{
 const ui=harness();
 // Deliberately tiny synthetic values; no real financial data belongs in tests.
 const snapshot={schemaVersion:1 as const,asOf:'2026-12-15',source:{label:'SYNTHETIC UI SOURCE',url:'https://accounting.moneyforward.com/',observedAt:'2026-12-15T00:00:00Z',syncedAt:null},bankAccounts:[{id:'synthetic',label:'SYNTHETIC ACCOUNT',balance:7}],bankMonthEnds:[],ledger:{asOf:'2026-12-15',source:'SYNTHETIC LEDGER',months:[{month:'2026-11',revenue:9,costOfSales:3,operatingExpenses:2,netIncome:1}],balanceSheets:[{month:'2026-11',assets:5,liabilities:3,equity:2}]}};
 const load=async()=>({version:'synthetic-v',record:{version:'synthetic-v',snapshot,importedAt:'2026-12-15T01:00:00Z',importedBy:'synthetic'}});
 ui.render('FinanceScreen',{load});await flush();const tree=ui.render('FinanceScreen',{load});assert.match(text(tree),/SYNTHETIC ACCOUNT/);assert.match(text(tree),/¥7/);assert.match(text(tree),/MF画面上の最終同期：\s*未確認/);assert.match(text(tree),/SYNTHETIC LEDGER/);
 const bank=nodes(tree).find(n=>typeof n.type==='function'&&n.type.name==='BankChart')!;assert.match(text((bank.type as any)(bank.props)),/未取得/);
 const waterfall=nodes(tree).find(n=>typeof n.type==='function'&&n.type.name==='WaterfallChart')!;assert.match(text((waterfall.type as any)(waterfall.props)),/当期純利益/);assert.match(text((waterfall.type as any)(waterfall.props)),/¥1/);ui.dispose();
});



test('compact management back returns to chooser and revoked finance cannot remain visible',()=>{
 const ui=harness(),child=React.createElement('Text',{},'existing sales');
 const loadFinance=async()=>({version:null,record:null});
 const props={offline:false,loadFinance,children:child};
 const press=(tree:any,label:string)=>{const action=nodes(tree).find(n=>n.type==='Pressable'&&(n.props.accessibilityLabel===label||text(n)===label));assert.ok(action,label+' is reachable');action.props.onPress();};
 let tree=ui.render('ManagementScreen',props);
 press(tree,'売上');tree=ui.render('ManagementScreen',props);
 assert.match(text(tree),/existing sales/);assert.doesNotMatch(text(tree),/マネーフォワード/);
 press(tree,'経営分析に戻る');tree=ui.render('ManagementScreen',props);
 assert.doesNotMatch(text(tree),/existing sales/);press(tree,'マネーフォワード');
 tree=ui.render('ManagementScreen',props);assert.ok(nodes(tree).some(n=>typeof n.type==='function'&&n.type.name==='FinanceScreen'));
 tree=ui.render('ManagementScreen',{...props,offline:true});
 assert.ok(!nodes(tree).some(n=>typeof n.type==='function'&&n.type.name==='FinanceScreen'));
 tree=ui.render('ManagementScreen',props);press(tree,'マネーフォワード');ui.render('ManagementScreen',props);
 tree=ui.render('ManagementScreen',{...props,loadFinance:undefined});
 assert.ok(!nodes(tree).some(n=>typeof n.type==='function'&&n.type.name==='FinanceScreen'));
 tree=ui.render('ManagementScreen',{...props,loadFinance:undefined});assert.doesNotMatch(text(tree),/マネーフォワード/);press(tree,'売上');
 assert.match(text(ui.render('ManagementScreen',{...props,loadFinance:undefined})),/existing sales/);ui.dispose();
});
