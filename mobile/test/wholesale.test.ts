import assert from 'node:assert/strict';
import test from 'node:test';
import {WholesaleController,WholesaleRejectedError,sortWholesale,wholesaleAmount,type WholesalePorts,type WholesaleData,type WholesaleRow} from '../src/domain/wholesale';
import type {WholesaleSaveRequest} from '../../lib/listing/wholesale';
import {wholesaleImageSource} from '../src/domain/wholesaleImage';
import {wholesaleRecovery,wholesaleRecoveryStore} from '../../lib/listing/wholesaleRecovery';
const row=(i:number):WholesaleRow=>({id:`item-${i}`,name:`商品${i}`,displayId:`SKU-${i}`,imageUrl:null,updatedAt:'v1',purchaseAmount:i,shipping:0,totalCost:i,sellingDays:i,quantity:i+1,saleStartDate:null,alreadyWholesale:false});
const data=(count=3):WholesaleData=>({items:Array.from({length:count},(_,i)=>row(i)),canEdit:true,snapshotVersion:'snapshot',checkedAt:null,unlinkedCount:0,ambiguousCount:0,warnings:[]});
const ports=(source:WholesaleData,save:WholesalePorts['save']):WholesalePorts=>({load:async()=>source,save,newMutationId:()=> 'mutation-one'});

test('first tap archives an unresolved receipt, selects fresh stock and retains exact retry across restart',async()=>{
 const disk=new Map<string,string>(),storage={getItem:(key:string)=>disk.get(key)??null,setItem:(key:string,value:string)=>{disk.set(key,value);},removeItem:(key:string)=>{disk.delete(key);}};
 const source={...data(3),recoveryOwner:'owner'},requests:WholesaleSaveRequest[]=[];let sequence=0;
 const p:WholesalePorts={...ports(source,async request=>{requests.push(structuredClone(request));return {results:request.items.map(i=>({id:i.id,status:requests.length===1?'unknown':'saved'}))};}),newMutationId:()=>`mutation-${++sequence}`,recovery:async owner=>wholesaleRecoveryStore(storage,owner)};
 const c=new WholesaleController(p);await c.load();c.toggle('item-0');await c.save();const original=structuredClone(requests[0]);
 source.items[1]={...source.items[1],updatedAt:'fresh-version',quantity:8};
 await c.toggle('item-1');assert.equal(c.unknown,false);assert.deepEqual(c.state.selected,['item-1']);assert.equal(c.quantity('item-1'),8);assert.equal(requests.length,1,'tap never resends previous mutation');assert.deepEqual(c.state.archivedSelections![0].request,original);
 assert(c.receiptBlocks('item-0'));await c.toggle('item-0');assert.deepEqual(c.state.selected,['item-1']);c.selectAll();assert.deepEqual(c.state.selected,['item-1','item-2']);c.clear();c.toggle('item-1');
 await c.save();assert.equal(requests[1].mutationId,'mutation-2');assert.deepEqual(requests[1].items,[{id:'item-1',expectedUpdatedAt:'fresh-version',quantity:8}]);
 const resumed=new WholesaleController(p);await resumed.load();assert.equal(resumed.unknown,false);assert.deepEqual(resumed.state.archivedSelections![0].request,original);assert.equal(resumed.canSelect('item-0'),false);resumed.state.selected=['item-0'];await resumed.save();assert.equal(requests.length,2,'save independently rejects overlap');resumed.clear();await resumed.retryArchived(original.mutationId);assert.deepEqual(requests[2],original);assert.equal(resumed.state.archivedSelections!.length,0);assert.equal(disk.size,0);
});

test('archive failure or owner change preserves the active receipt and never sends or selects anew',async()=>{
 for(const failure of ['storage','owner'] as const){
  const disk=new Map<string,string>();let fail=false,calls=0;
  const storage={getItem:(key:string)=>disk.get(key)??null,setItem:(key:string,value:string)=>{if(fail&&key.endsWith(':archives'))throw Error('disk full');disk.set(key,value);},removeItem:(key:string)=>{disk.delete(key);}};
  const source={...data(2),recoveryOwner:'owner'},p:WholesalePorts={...ports(source,async request=>{calls++;return {results:request.items.map(i=>({id:i.id,status:'unknown'}))};}),recovery:async owner=>wholesaleRecoveryStore(storage,owner)};
  const c=new WholesaleController(p);await c.load();c.toggle('item-0');await c.save();const before=(await wholesaleRecoveryStore(storage,'owner').read())!;fail=true;if(failure==='owner')source.recoveryOwner='other';
  await c.toggle('item-1');assert(c.unknown);assert.deepEqual(c.state.selected,['item-0']);assert.deepEqual((await wholesaleRecoveryStore(storage,'owner').read())!.request,before.request);assert.equal(calls,1);
 }
});

test('rapid taps during receipt archival cannot race two fresh drafts',async()=>{
 const disk=new Map<string,string>(),storage={getItem:(key:string)=>disk.get(key)??null,setItem:(key:string,value:string)=>{disk.set(key,value);},removeItem:(key:string)=>{disk.delete(key);}};
 const source={...data(3),recoveryOwner:'owner'};let calls=0;
 const c=new WholesaleController({...ports(source,async request=>{calls++;return {results:request.items.map(i=>({id:i.id,status:'unknown'}))};}),recovery:async owner=>wholesaleRecoveryStore(storage,owner)});
 await c.load();c.toggle('item-0');await c.save();const first=c.toggle('item-1');c.toggle('item-2');await first;assert.deepEqual(c.state.selected,['item-1']);assert.equal(calls,1);assert.equal(c.state.archivedSelections?.length,1);
});

test('restart recovers same request even after every active listing disappeared',async()=>{
 const disk=new Map<string,string>(),storage={getItem:(k:string)=>disk.get(k)??null,setItem:(k:string,v:string)=>{disk.set(k,v);},removeItem:(k:string)=>{disk.delete(k);}};
 const source={...data(1),recoveryOwner:'owner'},sent:WholesaleSaveRequest[]=[];
 const p:WholesalePorts={...ports(source,async r=>{sent.push(structuredClone(r));if(sent.length===1)throw Error('lost response');return {results:r.items.map(i=>({id:i.id,status:'already'}))};}),recovery:async owner=>wholesaleRecoveryStore(storage,owner)};
 const first=new WholesaleController(p);await first.load();first.toggle('item-0');await first.save();assert(first.unknown);
 source.items=[];source.snapshotVersion=null;
 const resumed=new WholesaleController(p);await resumed.load();assert(resumed.unknown);assert.equal(resumed.state.data!.items[0].name,'商品0');await resumed.save();assert.deepEqual(sent[0],sent[1]);assert.equal(resumed.unknown,false);assert.equal(disk.size,0);
});
test('failed local durable write never sends business mutation',async()=>{
 let writes=0;const source={...data(1),recoveryOwner:'owner'};
 const c=new WholesaleController({...ports(source,async()=>{writes++;return {results:[]};}),recovery:async owner=>wholesaleRecoveryStore({getItem:()=>null,setItem:()=>{throw Error('disk full');},removeItem:()=>{}},owner)});
 await c.load();c.toggle('item-0');await c.save();assert.equal(writes,0);assert.match(c.state.error,/送信していません/);assert.equal(c.canLeave,false);
});
test('native authentication cookies never go to external catalogue image hosts',()=>{
 const headers={Cookie:'BELLO-session'};
 assert.deepEqual(wholesaleImageSource('https://bello.example/api/image','https://bello.example',headers),{uri:'https://bello.example/api/image',headers});
 for(const uri of ['https://econveni.example/image.jpg','https://bello.example.attacker.test/image','http://bello.example/image','invalid'])assert.deepEqual(wholesaleImageSource(uri,'https://bello.example',headers),{uri});
});

test('every numeric field supports both directions and missing values remain distinct and last',()=>{
 for(const key of ['purchaseAmount','shipping','totalCost','sellingDays','quantity'] as const){const rows=[{...row(2),[key]:null},{...row(1),[key]:8},{...row(0),[key]:0}];assert.deepEqual(sortWholesale(rows,key,'asc').map(i=>i.id),['item-0','item-1','item-2']);assert.deepEqual(sortWholesale(rows,key,'desc').map(i=>i.id),['item-1','item-0','item-2']);}
 assert.equal(wholesaleAmount(0),'¥0');assert.equal(wholesaleAmount(null),'未登録');
});
test('select all and individual toggle never submit more than 100',async()=>{
 let submitted=0;const c=new WholesaleController(ports(data(101),async request=>{submitted=request.items.length;return {results:request.items.map(i=>({id:i.id,status:'saved'}))};}));await c.load();c.selectAll();assert.equal(c.state.selected.length,100);c.toggle('item-100');assert.equal(c.state.selected.length,100);assert.match(c.state.error,/100/);await c.save();assert.equal(submitted,100);
});
test('partial confirmed results clear only successes and preserve identity through sorting',async()=>{
 const c=new WholesaleController(ports(data(),async request=>({results:request.items.map((i,index)=>({id:i.id,status:index===1?'failed':'saved',message:index===1?'競合':'追加済み'}))})));await c.load();c.selectAll();const selected=[...c.state.selected];sortWholesale(c.state.data!.items,'quantity','desc');assert.deepEqual(c.state.selected,selected);await c.save();assert.deepEqual(c.state.selected,['item-1']);assert.equal(c.state.data!.items[0].alreadyWholesale,true);assert.equal(c.unknown,false);c.clear();assert.equal(c.state.selected.length,0);
});
test('unknown network result retries identical mutation and versions; controls stay locked',async()=>{
 const requests:WholesaleSaveRequest[]=[];const c=new WholesaleController(ports(data(),async request=>{requests.push(request);if(requests.length===1)throw Error('network');return {results:request.items.map(i=>({id:i.id,status:'already'}))};}));await c.load();c.toggle('item-0');await c.save();assert.equal(c.unknown,true);c.clear();assert.deepEqual(c.state.selected,['item-0']);await c.save();assert.deepEqual(requests[0],requests[1]);assert.equal(c.unknown,false);assert.deepEqual(c.state.selected,[]);
});
test('known pre-write rejection unlocks reload and selection',async()=>{
 const c=new WholesaleController(ports(data(),async()=>{throw new WholesaleRejectedError('権限を確認してください');}));await c.load();c.toggle('item-0');await c.save();assert.equal(c.unknown,false);assert.equal(c.state.error,'権限を確認してください');c.clear();assert.deepEqual(c.state.selected,[]);await c.load();assert.equal(c.state.error,'');
});
test('backend unknown response remains reconcilable with original request',async()=>{
 const requests:WholesaleSaveRequest[]=[];const c=new WholesaleController(ports(data(),async request=>{requests.push(request);return {results:request.items.map(i=>({id:i.id,status:requests.length===1?'unknown':'already'}))};}));await c.load();c.toggle('item-0');await c.save();assert.equal(c.unknown,true);await c.save();assert.deepEqual(requests[0],requests[1]);assert.equal(c.unknown,false);
});

test('mixed receipt keeps three successes deselected across reload/restart and unlocks on terminal retry failures',async()=>{
 const disk=new Map<string,string>(),storage={getItem:(key:string)=>disk.get(key)??null,setItem:(key:string,value:string)=>{disk.set(key,value);},removeItem:(key:string)=>{disk.delete(key);}};
 const source={...data(6),recoveryOwner:'actor'},requests:WholesaleSaveRequest[]=[];let loads=0;
 const p:WholesalePorts={load:async()=>{loads++;return source;},newMutationId:()=> 'original-request',recovery:async owner=>wholesaleRecoveryStore(storage,owner),save:async request=>{requests.push(structuredClone(request));return {results:request.items.map((item,index)=>({id:item.id,status:requests.length===1?(index<3?'saved':index===5?'failed':'unknown'):'failed',message:index<3?'追加済み':'サーバーの再認証が必要です'}))};}};
 const first=new WholesaleController(p);await first.load();first.selectAll();await first.save();assert(first.unknown);assert(first.canLeave);assert.deepEqual(first.state.selected,['item-3','item-4','item-5']);assert.equal(first.state.outcomes.filter(r=>r.success).length,3);
 await first.load();assert.equal(loads,2);assert.equal(requests.length,1);assert.deepEqual(first.state.selected,['item-3','item-4','item-5']);assert(first.state.data!.items[0].alreadyWholesale);
 const resumed=new WholesaleController(p);source.items=[];await resumed.load();assert(resumed.unknown);assert.deepEqual(resumed.state.selected,['item-3','item-4','item-5']);assert.equal(resumed.state.outcomes.filter(r=>r.success).length,3);
 resumed.clear();assert.equal(resumed.state.selected.length,3);await resumed.save();assert.deepEqual(requests[0],requests[1]);assert.equal(resumed.unknown,false);assert.deepEqual(resumed.state.selected,['item-3','item-4','item-5']);assert.equal(resumed.state.outcomes.filter(r=>r.success).length,3);assert.equal(disk.size,0);resumed.clear();assert.equal(resumed.state.selected.length,0);
});

test('lost response followed by confirmed failures releases recovery without another operation',async()=>{
 let calls=0;const c=new WholesaleController(ports(data(2),async request=>{if(++calls===1)throw Error('lost response');return {results:request.items.map(i=>({id:i.id,status:'failed'}))};}));await c.load();c.selectAll();await c.save();assert(c.unknown);await c.save();assert.equal(c.unknown,false);c.clear();assert.equal(c.state.selected.length,0);
});

test('malformed result status never clears the immutable receipt',async()=>{
 const c=new WholesaleController(ports(data(1),async request=>({results:[{id:request.items[0].id,status:'invalid' as 'saved'}]})));await c.load();c.selectAll();await c.save();assert(c.unknown);assert.equal(c.state.selected.length,1);
});

test('next open exposes and imports exact original seven selections without a business save',async()=>{const source={...data(7),recoveryOwner:'owner'},original={mutationId:'original-seven',snapshotVersion:'old-snapshot',items:source.items.map(row=>({id:row.id,expectedUpdatedAt:row.updatedAt,quantity:row.quantity!}))};let saved=JSON.stringify(wholesaleRecovery(original,source.items,'owner')),imports=0,writes=0;const c=new WholesaleController({...ports({...source,items:[],snapshotVersion:null},async()=>{writes++;return {results:[]};}),recovery:async owner=>wholesaleRecoveryStore({getItem:key=>key.endsWith(':archives')?null:saved,setItem:(_key,value)=>{saved=value;},removeItem:()=>{}},owner),importSelection:async envelope=>{imports++;assert.deepEqual(envelope.request,original);assert.equal(envelope.rows.length,7);}});await c.load();assert.equal(imports,1);assert.equal(writes,0);assert.equal(c.state.previousSelection?.request.items.length,7);assert.equal(c.state.previousSelection?.rows[6].name,'商品6');assert(c.unknown);});

test('selection import outage keeps local original identities visible and never executes a save',async()=>{const source={...data(1),recoveryOwner:'owner'},original={mutationId:'original-one',snapshotVersion:'old',items:[{id:'item-0',expectedUpdatedAt:'v1',quantity:1}]};const saved=JSON.stringify(wholesaleRecovery(original,source.items,'owner'));let writes=0;const c=new WholesaleController({...ports(source,async()=>{writes++;return {results:[]};}),recovery:async owner=>wholesaleRecoveryStore({getItem:key=>key.endsWith(':archives')?null:saved,setItem:()=>{},removeItem:()=>{}},owner),importSelection:async()=>{throw Error('offline');}});await c.load();assert.equal(c.state.previousSelection?.rows[0].name,'商品0');assert.match(c.state.notice,/保持/);assert.equal(writes,0);assert(c.unknown);});
test('read-only viewers cannot select or save; reload excludes already tagged items',async()=>{
 let saves=0;const source=data();source.canEdit=false;const c=new WholesaleController(ports(source,async()=>{saves++;return {results:[]};}));await c.load();c.selectAll();c.toggle('item-0');await c.save();assert.equal(c.state.selected.length,0);assert.equal(saves,0);source.canEdit=true;await c.load();c.toggle('item-0');source.items[0].alreadyWholesale=true;await c.load();assert.equal(c.state.selected.length,0);
});


test('業販数量を保持して送信し、在庫内分割の親は残数を表示しEC反映待ちにしない',async()=>{
 let request:WholesaleSaveRequest|undefined;const source=data();source.items[0].quantity=3;
 const c=new WholesaleController(ports(source,async r=>{request=r;return {results:[{id:'item-0',status:'saved',splitId:'child',remainingQuantity:2,updatedAt:'v2'}]};}));await c.load();c.toggle('item-0');c.setQuantity('item-0',1);await c.save();assert.equal(request!.items[0].quantity,1);assert.equal(c.state.data!.items[0].quantity,2);assert.equal(c.state.data!.items[0].alreadyWholesale,false);assert.equal(c.state.data!.items[0].ecQuantityPending,false);assert.match(c.state.outcomes[0].message,/BELLO在庫内の分割が完了/);c.toggle('item-0');assert.equal(c.state.selected.length,1);c.clear();c.selectAll();assert(c.state.selected.includes('item-0'));
});
test('数量0・小数・在庫超過は送信せず、結果不明時は数量変更を止め同内容で照合',async()=>{
 const source=data();source.items[0].quantity=3;let writes=0;const c=new WholesaleController(ports(source,async r=>{writes++;return {results:r.items.map(i=>({id:i.id,status:'unknown'}))};}));await c.load();c.toggle('item-0');for(const qty of [0,1.5,4]){c.setQuantity('item-0',qty);await c.save();}assert.equal(writes,0);c.setQuantity('item-0',1);await c.save();c.setQuantity('item-0',2);assert.equal(c.quantity('item-0'),1);
});

test('旧EC保留記録は表示に保持し、新しい受付として再送信しない',async()=>{
 const source=data(1);source.items[0]={...source.items[0],ecQuantityPending:true,ecQuantityMessage:'旧処理の保留記録です。外部処理は再開しません。'};let writes=0;
 const c=new WholesaleController(ports(source,async()=>{writes++;return {results:[]};}));await c.load();c.toggle('item-0');c.selectAll();await c.save();
 assert.equal(c.state.data!.items[0].ecQuantityPending,true);assert.match(c.state.data!.items[0].ecQuantityMessage!,/再開しません/);assert.equal(c.state.selected.length,0);assert.equal(writes,0);
});
