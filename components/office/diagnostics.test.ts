import {test} from 'node:test';
import assert from 'node:assert/strict';
import {diagnostics} from './diagnostics';
import type {OfficeData} from './model';
const now=Date.parse('2026-12-31T15:10:00Z');
const data={agents:[{id:'listing',name:'出品',connection:{state:'未設定'}},{id:'dev',name:'開発',connection:{state:'接続中'}}],tasks:['failed','completed','queued','waiting_input'].map((status,i)=>({agent:'dev',status,at:i?'2026-12-31T15:00:00Z':'2026-12-31T14:59:59Z',updatedAt:'2026-12-31T15:05:00Z'}))} as unknown as OfficeData;
test('JST midnight, counts by agent and queue delay',()=>{
 const [listing,dev]=diagnostics(data,now);
 assert.equal(listing.status,'社内下書きのみ');assert.equal(listing.total,0);
 assert.deepEqual([dev.total,dev.failed,dev.done,dev.waiting,dev.pending],[3,0,1,1,1]);
 assert.match(dev.status,/5分以上/);assert.match(dev.status,/失敗履歴 1件/);
 assert.doesNotMatch(diagnostics(data,now-1)[1].status,/5分以上/);
});
test('pause does not report available',()=>assert.match(diagnostics({...data,paused:true},now)[1].status,/停止中/));
