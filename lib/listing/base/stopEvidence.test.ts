import {test} from 'node:test';
import assert from 'node:assert/strict';
import {baseItemMissing} from './stopEvidence';
test('BASE missing item vs unknown or unauthorised detail',async()=>{
 for(const [status,body,expected] of [[404,'',true],[400,'{"error":"no_item"}',true],[400,'{"error":"no_item","item":{}}',false],[400,'bad',false],[403,'{"error":"no_item"}',false],[400,'{"error":"bad_request"}',false],[200,'{}',false]] as const){
  const r=new Response(body,{status});
  assert.equal(await baseItemMissing(r),expected);
  assert.equal(await r.text(),body);
 }
});
