// Isolated component-level iPhone fixture; the only save port is a local fake.
const assert=require('node:assert/strict'),vm=require('node:vm'),{build}=require('esbuild'),crypto=require('node:crypto');
const all=n=>Array.isArray(n)?n.flatMap(all):n&&typeof n==='object'&&n.props?[n,...all(n.props.children)]:[];
const text=n=>Array.isArray(n)?n.map(text).join(''):n&&typeof n==='object'&&n.props?text(n.props.children):typeof n==='string'||typeof n==='number'?String(n):'';
const find=(tree,predicate)=>{const n=all(tree).find(predicate);assert(n,'Expected screen element');return n;};
const fixture={id:'11111111-1111-4111-8111-111111111111',sku:'TEST-ONLY',name:'【在庫3】テスト用コーヒーテーブル',quantity:3,unit:'台',category:'販売中',updatedAt:'2026-12-06T00:00:00.000Z',details:{market:'',salePrice:'',externalProductId:''}};
async function harness(props){
 const slots=[];let cursor=0;const same=(a,b)=>a&&b&&a.length===b.length&&a.every((v,i)=>v===b[i]);
 const hooks={useState(initial){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return[slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},useRef(initial){const i=cursor++;return slots[i]??(slots[i]={current:initial});},useCallback(fn,deps){const i=cursor++;if(!slots[i]||!same(slots[i].deps,deps))slots[i]={fn,deps};return slots[i].fn;},useEffect(){}};
 const bundle=await build({entryPoints:['mobile/src/ui/SoldOutScreen.tsx'],bundle:true,platform:'node',format:'cjs',jsx:'automatic',write:false,external:['react','react/jsx-runtime'],plugins:[{name:'native-host',setup(b){b.onResolve({filter:/^react-native$|\.\/DateField$|\.\/InventoryOperationControls$/},a=>({path:a.path,namespace:'host'}));b.onLoad({filter:/.*/,namespace:'host'},a=>({contents:a.path==='react-native'?"export const KeyboardAvoidingView='KeyboardAvoidingView',Modal='Modal',Pressable='Pressable',ScrollView='ScrollView',Text='Text',TextInput='TextInput',View='View';export const Platform={OS:'ios'},StyleSheet={create:v=>v};":"export const DateField='DateField',OperationQuantity='OperationQuantity',OperationConfirmation='OperationConfirmation',operationStyles={};"}));}}]});
 const module={exports:{}};vm.runInNewContext(bundle.outputFiles[0].text,{module,exports:module.exports,require:n=>n==='react'?hooks:require(n),crypto,console,AbortController,setTimeout,clearTimeout,URL});return()=>{cursor=0;return module.exports.SoldOutScreen(props);};
}
(async()=>{
 const requests=[];let result;
 const render=await harness({item:fixture,ports:{newMutationId:()=>crypto.randomUUID(),sell:async request=>{requests.push(request);return {source:{...fixture,quantity:2},sold:{...fixture,id:'fixture-sold',quantity:1,category:'売り切れ',name:request.name}};}},onSaved:value=>{result=value;},onCancel(){}});
 let tree=render();const choice=()=>find(tree,n=>n.props.accessibilityRole==='checkbox');assert.equal(choice().props.accessibilityState.checked,false);
 find(tree,n=>n.type==='OperationQuantity').props.onChange('1');tree=render();
 find(tree,n=>n.type==='TextInput'&&n.props.accessibilityLabel==='商品名').props.onChangeText('【公式LINE すぎもと様】テスト用コーヒーテーブル');tree=render();
 find(tree,n=>n.type==='DateField'&&n.props.label==='販売終了日').props.onChange('2026-12-06');tree=render();
 assert.equal(find(tree,n=>n.type==='TextInput'&&n.props.accessibilityLabel==='ID').props.value,'');
 find(tree,n=>n.type==='Pressable'&&n.props.accessibilityLabel==='市場').props.onPress();tree=render();find(tree,n=>n.type==='Pressable'&&text(n)==='直接取引').props.onPress();tree=render();
 find(tree,n=>n.type==='TextInput'&&n.props.accessibilityLabel==='販売価格').props.onChangeText('36000');tree=render();
 assert.equal(choice().props.accessibilityState.checked,false);find(tree,n=>n.type==='Pressable'&&text(n)==='内容確認').props.onPress();tree=render();
 const confirmation=find(tree,n=>n.type==='OperationConfirmation');assert.equal(confirmation.props.visible,true);const shown=text(confirmation);assert(shown.includes('売却 1点 / 残り 2点'));assert(shown.includes('直接取引'));assert(shown.includes('36000'));assert(shown.includes('2026-12-06'));assert(shown.includes('通常の売却登録'));assert(shown.includes('【公式LINE すぎもと様】'));
 confirmation.props.onConfirm();await new Promise(resolve=>setImmediate(resolve));assert.equal(requests.length,1);const request=requests[0];assert.equal(request.quantity,1);assert.equal(request.market,'直接取引');assert.equal(request.externalProductId,'');assert.equal(request.salePrice,36000);assert.equal(request.saleEndDate,'2026-12-06');assert(request.name.startsWith('【公式LINE すぎもと様】'));assert(!request.withoutEconveniListing);assert.equal(result.source.quantity,2);assert.equal(result.sold.quantity,1);assert.equal(result.sold.category,'売り切れ');
 console.log('PASS: iOS component fixture: 3→2+1, direct sale, 2026-12-06, ¥36,000, blank ID, unchecked listing exclusion, confirmation and fake save. No network or production writes.');
})().catch(error=>{console.error(error.stack);process.exitCode=1});
