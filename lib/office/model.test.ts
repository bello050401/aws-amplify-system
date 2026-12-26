import test from 'node:test';
import assert from 'node:assert/strict';
import {create,step,transition,visible} from './model';
const admin={owner:'a',role:'ADMIN'} as const,staff={owner:'b',role:'EDITOR'} as const;
const t=create(admin,'1','analysis','滞留候補を抽出');
test('no borrowed roles or shared access',()=>{
 assert.throws(()=>create(staff,'2','analysis','抽出'));
 assert.equal(visible(staff,t),false);assert.equal(visible(staff,{...t,role:'ADMIN',actor:staff.owner,agent:'listing'}),false);
 assert.throws(()=>create({...staff,role:'VIEWER'},'3','listing','下書き'));
 assert.equal(visible({...staff,owner:'c'},create(staff,'4','listing','下書き')),false);
});
test('handoff keeps original actor and rejects cycles',()=>{
 const c=create(admin,'2','listing','説明',undefined,t);
 assert.equal(c.root,t.id);assert.throws(()=>create(admin,'3','analysis','再分析',undefined,c));
 assert.throws(()=>create(staff,'4','listing','説明',undefined,t));
});
test('approval bound to version; cancelled and unknown results cannot be replayed',()=>{
 const a=step(t,'waiting_approval','承認',{result:'草稿'});
 assert.throws(()=>transition(a,admin,'approve','',t.updatedAt));
 assert.ok(transition(a,admin,'approve','',a.updatedAt).approved);
 const x=transition(a,admin,'cancel','',a.updatedAt);
 assert.throws(()=>transition(x,admin,'retry','',x.updatedAt));
 const unknown=step(t,'failed','未確認',{modelPending:true});
 assert.throws(()=>transition(unknown,admin,'retry','',unknown.updatedAt));
});
test('answer resumes the same task, stale lease cleared',()=>{
 const a=step(t,'waiting_input','確認',{lease:'old'});
 const x=transition(a,admin,'answer','追加情報',a.updatedAt);
 assert.equal(x.id,t.id);assert.equal(x.lease,undefined);assert.equal(x.status,'queued');
 assert.ok(x.events.length>1);
});
