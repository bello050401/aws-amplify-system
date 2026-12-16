import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';
import {readFinanceEnvelope} from '../src/domain/finance';
import * as model from '../../lib/finance/model';
import * as presentation from '../../lib/finance/presentation';
const compiled=ts.transpileModule(readFileSync(new URL('../src/ui/ManagementScreen.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;
function text(v:any):string{if(v==null||typeof v==='boolean')return '';if(Array.isArray(v))return v.map(text).join(' ');if(React.isValidElement(v))return text((v.props as any).children);return String(v);}
function nodes(v:any):React.ReactElement<any>[]{if(Array.isArray(v))return v.flatMap(nodes);if(!React.isValidElement(v))return [];return [v,...nodes((v.props as any).children)];}
function harness(){const states:any[]=[],effects:any[]=[],pending:(()=>void)[]=[];let c=0,e=0;const hooks={__esModule:true,default:React,useState:(initial:any)=>{const i=c++;if(!(i in states))states[i]=typeof initial==='function'?initial():initial;return [states[i],(v:any)=>states[i]=typeof v==='function'?v(states[i]):v];},useEffect:(fn:any,deps:any[])=>{const i=e++,old=effects[i];if(!old||deps.some((d,j)=>d!==old.deps[j]))pending.push(()=>{old?.cleanup?.();effects[i]={deps,cleanup:fn()};});}};const exports:any={};const native=Object.fromEntries(['ActivityIndicator','Pressable','ScrollView','Text','View'].map(n=>[n,n]));vm.runInNewContext(compiled+'\nexports.FinanceScreen=FinanceScreen;',{exports,require:(n:string)=>n==='react'?hooks:n==='react-native'?{...native,Linking:{openURL:()=>{}},StyleSheet:{create:(v:any)=>v}}:n==='react-native-svg'?{__esModule:true,default:'Svg',Line:'Line',Circle:'Circle',Polyline:'Polyline'}:n.includes('finance/model')?model:n.includes('finance/presentation')?presentation:{colors:{}}});return {render:(name:string,p:any)=>{c=0;e=0;const tree=exports[name](p);pending.splice(0).forEach(fn=>fn());return tree;},dispose:()=>effects.forEach(e=>e.cleanup?.())};}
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
 const comparison=nodes(tree).filter(n=>typeof n.type==='function'&&n.type.name==='Comparison');assert.equal(comparison.length,2);const pl=(comparison[0].type as any)(comparison[0].props);assert.match(text(pl),/純利益/);assert.match(text(pl),/粗利/);assert.match(text(pl),/¥1/);assert.match(text(pl),/未取得/);assert.equal(comparison[0].props.rows.length,6);assert.equal(comparison[1].props.rows.length,3);ui.dispose();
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

test('bank-only view renders exact zero markers and never joins an unobserved month',async()=>{
 const ui=harness();
 const snapshot:model.FinanceSnapshot={schemaVersion:1,asOf:'2026-12-16',source:{label:'SYNTHETIC',url:'https://accounting.moneyforward.com/',observedAt:'2026-12-16T00:00:00Z',syncedAt:null},bankAccounts:[{id:'synthetic',label:'SYNTHETIC',balance:7}],bankMonthEnds:[{date:'2026-03-31',balance:0,source:'SYNTHETIC'},{date:'2026-11-30',balance:4,source:'SYNTHETIC'}],ledger:null};
 const load=async()=>({version:'s',record:{version:'s',snapshot,importedAt:'2026-12-16T00:00:00Z',importedBy:'s'}});
 ui.render('FinanceScreen',{load});await flush();const tree=ui.render('FinanceScreen',{load});
 assert.match(text(tree),/決算データは未登録/);
 const bank=nodes(tree).find(n=>typeof n.type==='function'&&n.type.name==='BankChart')!;
 const chart=(bank.type as any)(bank.props),all=nodes(chart),lines=all.filter(n=>n.type==='Polyline');
 assert.equal(all.filter(n=>n.type==='Circle').length,3);assert.equal(lines.length,1);
 assert.equal(lines[0].props.points.split(' ').length,2);assert.match(text(chart),/¥0/);assert.match(text(chart),/2026-03-31/);assert.match(text(chart),/未取得/);
 let scrolled=false;chart.props.ref({scrollToEnd:({animated}:any)=>{assert.equal(animated,false);scrolled=true;}});chart.props.onContentSizeChange();assert.equal(scrolled,true);ui.dispose();
});

test('partial PL and BS-only month keep prior values and distinct cutoffs',async()=>{
 const ui=harness();
 const snapshot:model.FinanceSnapshot={schemaVersion:1,asOf:'2026-12-17',source:{label:'SYNTHETIC',url:'https://accounting.moneyforward.com/',observedAt:'2026-12-17T00:00:00Z',syncedAt:null},bankAccounts:[{id:'synthetic',label:'SYNTHETIC',balance:7}],bankMonthEnds:[],ledger:{asOf:'2026-12-16',source:'SYNTHETIC',months:[{month:'2026-11',revenue:9,costOfSales:3,operatingExpenses:2,netIncome:1}],balanceSheets:[{month:'2026-12',assets:5,liabilities:3,equity:2}]}};
 const load=async()=>({version:'s',record:{version:'s',snapshot,importedAt:'2026-12-17T00:00:00Z',importedBy:'s'}});
 ui.render('FinanceScreen',{load});await flush();const tree=ui.render('FinanceScreen',{load}),comparisons=nodes(tree).filter(n=>typeof n.type==='function'&&n.type.name==='Comparison');
 assert.match(text(tree),/集計期間が異なります/);assert.equal(comparisons.length,2);
 assert.match(comparisons[0].props.currentLabel,/2026-12-16/);assert.match(comparisons[0].props.previousLabel,/2026-11-30/);
 assert.match(comparisons[1].props.currentLabel,/2026-12-16/);assert.doesNotMatch(comparisons[1].props.currentLabel,/2026-12-17/);
 assert.equal(comparisons[0].props.rows[0].value,undefined);assert.equal(comparisons[0].props.rows[0].previous,9);
 assert.equal(comparisons[1].props.rows[0].value,5);assert.equal(comparisons[1].props.rows[0].previous,undefined);
 assert.doesNotMatch(text(tree),/%|前月比/);ui.dispose();
});

test('monthly statements expose January reference separately and never fill official totals',async()=>{
 const ui=harness();
 const snapshot:model.FinanceSnapshot={schemaVersion:1,asOf:'2026-12-16',source:{label:'SYNTHETIC',url:'https://accounting.moneyforward.com/',observedAt:'2026-12-16T00:00:00Z',syncedAt:null},bankAccounts:[],bankMonthEnds:[],ledger:{asOf:'2026-12-16',source:'SYNTHETIC LEDGER',months:[{month:'2026-10',revenue:9,costOfSales:3,operatingExpenses:2,netIncome:1}],balanceSheets:[]},managementKpis:{source:{label:'SYNTHETIC MANAGEMENT',url:'https://drive.google.com/synthetic',observedAt:'2026-12-16T00:00:00Z',sheet:'SYNTHETIC SHEET'},months:[{month:'2026-01',entity:'individual',revenue:8,grossProfit:4.6,operatingIncome:2}]}};
 const load=async()=>({version:'s',record:{version:'s',snapshot,importedAt:'2026-12-16T00:00:00Z',importedBy:'s'}});
 ui.render('FinanceScreen',{load});await flush();let tree=ui.render('FinanceScreen',{load});
 assert.match(text(tree),/損益計算書（PL）・単月/);assert.match(text(tree),/期中累計/);assert.match(text(tree),/時点残高/);assert.match(text(tree),/2026-11、2026-12/);
 const january=nodes(tree).find(n=>n.type==='Pressable'&&text(n)==='2026-01');assert.ok(january);january.props.onPress();tree=ui.render('FinanceScreen',{load});
 assert.match(text(tree),/参考・管理表/);assert.match(text(tree),/個人事業/);assert.match(text(tree),/SYNTHETIC MANAGEMENT/);assert.ok(text(tree).indexOf('SYNTHETIC MANAGEMENT')<text(tree).indexOf('損益計算書（PL）・単月'));
 const official=nodes(tree).filter(n=>typeof n.type==='function'&&n.type.name==='Comparison');assert.ok(official.every(n=>n.props.rows.every((row:any)=>row.value===undefined)));
 const toggle=nodes(tree).find(n=>n.type==='Pressable'&&n.props.accessibilityState?.expanded===true);assert.ok(toggle);toggle.props.onPress();tree=ui.render('FinanceScreen',{load});assert.doesNotMatch(text(tree),/SYNTHETIC MANAGEMENT/);nodes(tree).find(n=>n.type==='Pressable'&&n.props.accessibilityState?.expanded===false)!.props.onPress();tree=ui.render('FinanceScreen',{load});
 assert.match(text(tree),/SYNTHETIC MANAGEMENT/);assert.match(text(tree),/SYNTHETIC SHEET/);assert.match(text(tree),/期中累計には含めません/);
 const values=nodes(tree).filter(n=>typeof n.type==='function'&&n.type.name==='Values');assert.equal(values.length,4);const cumulative=values.find(n=>n.props.rows.length===6)!,reference=values.find(n=>n.props.rows.length===3)!;assert.ok(cumulative.props.rows.every((row:any)=>row.value===undefined));assert.deepEqual(reference.props.rows.map((row:any)=>row.value),[8,4.6,2]);const displayed=text((reference.type as any)(reference.props));assert.match(displayed,/¥5/);assert.doesNotMatch(displayed,/¥4\.6/);assert.match(text(tree),/円単位に丸めて表示/);
 const outer=nodes(tree).filter(n=>n.type==='ScrollView'&&!n.props.horizontal);assert.equal(outer.length,1);snapshot.ledger!.months.push({month:'2026-01',revenue:6,costOfSales:2,operatingExpenses:1,netIncome:1});january.props.onPress();tree=ui.render('FinanceScreen',{load});assert.doesNotMatch(text(tree),/SYNTHETIC MANAGEMENT/);assert.ok(nodes(tree).some(n=>n.type==='Pressable'&&n.props.accessibilityState?.expanded===false));const officialJanuary=nodes(tree).find(n=>typeof n.type==='function'&&n.type.name==='Comparison')!;assert.equal(officialJanuary.props.rows[0].value,6);ui.dispose();
});

test('iPhone annual selector shows completed, unfinished and missing official years without summing BS',async()=>{
 const ui=harness(),months=Array.from({length:15},(_,index)=>new Date(Date.UTC(2025,9+index,1)).toISOString().slice(0,7));
 const snapshot:model.FinanceSnapshot={schemaVersion:1,asOf:'2026-12-17',source:{label:'Synthetic',url:'https://accounting.moneyforward.com/',observedAt:'2026-12-17T00:00:00Z',syncedAt:null},bankAccounts:[],bankMonthEnds:[],ledger:{asOf:'2026-12-16',source:'Synthetic official',months:months.map(month=>({month,revenue:100,costOfSales:30,operatingExpenses:20,netIncome:40})),balanceSheets:[{month:'2026-08',assets:100,liabilities:30,equity:70},{month:'2026-12',assets:200,liabilities:60,equity:140}]}};
 const load=async()=>({version:'s',record:{version:'s',snapshot,importedAt:'2026-12-17T00:00:00Z',importedBy:'s'}});ui.render('FinanceScreen',{load});await flush();let tree=ui.render('FinanceScreen',{load});
 const annualValues=(tree:any)=>nodes(tree).filter(n=>typeof n.type==='function'&&n.type.name==='Values').slice(-2);
 assert.match(text(tree),/年度未完了/);assert.match(text(tree),/年換算額ではありません/);assert.equal(annualValues(tree)[0].props.rows[0].value,300);assert.equal(annualValues(tree)[1].props.rows[0].value,200);
 const prior=nodes(tree).find(n=>n.type==='Pressable'&&n.props.accessibilityLabel==='2025年度');assert.ok(prior);prior.props.onPress();tree=ui.render('FinanceScreen',{load});assert.match(text(tree),/年度終了/);assert.match(text(tree),/2026-08-31/);assert.match(text(tree),/期末残高として扱いません/);assert.equal(annualValues(tree)[0].props.rows[0].value,1200);assert.equal(annualValues(tree)[1].props.rows[0].value,100);
 snapshot.ledger!.months=snapshot.ledger!.months.filter(month=>month.month!=='2026-03');tree=ui.render('FinanceScreen',{load});assert.match(text(tree),/未取得月：\s*2026-03/);assert.ok(annualValues(tree)[0].props.rows.every((row:any)=>row.value===undefined));assert.ok(nodes(tree).some(n=>n.type==='ScrollView'&&n.props.horizontal&&n.props.accessibilityLabel==='対象年度'));ui.dispose();
});
