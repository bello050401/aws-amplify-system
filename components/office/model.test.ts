import test from 'node:test';
import assert from 'node:assert/strict';
import {representativeTask,statusLabel,type OfficeTask} from './model';
const task=(status:OfficeTask['status'],agent:OfficeTask['agent']='dev',at='2026-12-27T00:00:00Z'):OfficeTask=>({id:status,agent,status,at,updatedAt:at,text:'確認',actor:'user',progress:'',events:[]});
test('room shows real outstanding input ahead of completed and running work',()=>{assert.equal(representativeTask([task('completed'),task('running'),task('waiting_input')],'dev')?.status,'waiting_input');assert.equal(representativeTask([task('running','analysis')],'dev'),undefined);});
test('room handles dependency wait and orders equal states by latest persisted time',()=>{assert.equal(statusLabel.waiting_dependency,'引き継ぎ待ち');assert.equal(representativeTask([task('running','dev','2026-12-26T00:00:00Z'),task('running')],'dev')?.at,'2026-12-27T00:00:00Z');});
