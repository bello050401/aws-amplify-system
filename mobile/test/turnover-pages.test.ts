import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchTurnoverReport,turnoverSession} from '../src/runtime/turnoverReport';

function page(offset:number,ids:string[],owner='a',revision=1,token='snapshot-a',extractedAt='2026-12-15T10:00:00Z') {
  return Response.json({schemaVersion:1,owner,asOf:'2026-12-15',snapshot:{token,extractedAt,settingsRevision:revision},
    settings:{},verification:{},history:{monthlySaleDurations:[],groups:[]},
    simulation:{scenarios:[],stockTotal:3,stockOffset:offset,stockLimit:2,candidates:ids.map(id=>({id}))}});
}
test('loads every stock page and preserves server ordering',async()=>{
  const positions:[number,string|undefined][]=[];
  const report=await fetchTurnoverReport('a',async(offset,token)=>{positions.push([offset,token]);return offset? page(2,['z'],'a',1,'snapshot-a','2026-12-15T10:01:00Z'):page(0,['x','y']);});
  assert.deepEqual(positions,[[0,undefined],[2,'snapshot-a']]);
  assert.deepEqual(report.simulation.candidates.map(row=>row.id),['x','y','z']);
});
test('denied requests and another owner cannot display a prior report',async()=>{
  for(const reply of [new Response(null,{status:403}),page(0,[],'b')])
    await assert.rejects(fetchTurnoverReport('a',async()=>reply),{name:'TurnoverAccessError'});
});
test('refuses mixed snapshots, duplicates or a page that makes no progress',async()=>{
  for(const next of [page(2,['z'],'a',2),page(2,['z'],'a',1,'snapshot-b'),page(2,['z'],'a',1,''),page(2,['x']),page(2,[])])
    await assert.rejects(fetchTurnoverReport('a',async offset=>offset?next:page(0,['x','y'])));
});

test('authentication refresh failure becomes access denial without exposing auth details',async()=>{
  for(const failure of [new Error('private refresh details'),Object.assign(new Error('expired token'),{name:'UserUnAuthenticatedException'})]) {
    await assert.rejects(turnoverSession(async()=>{throw failure;}),error=>{
      assert.equal((error as Error).name,'TurnoverAccessError');
      assert.doesNotMatch((error as Error).message,/private|expired/);
      return true;
    });
  }
  const session={owner:'a'};
  assert.equal(await turnoverSession(async()=>session),session);
});
