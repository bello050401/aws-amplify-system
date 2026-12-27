import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {desktop,operate,owned} from './office-pc.mjs'
const job={agent:'dev',directOwner:true,text:'閲覧テスト'}
test('only direct owner development requests',()=>{
 for(const override of [{agent:'analysis'},{directOwner:false},{readOnly:true},{reply:{}},{document:{}}])
  assert.equal(owned({...job,...override}),false)
})
for(const mode of ['done','blocked','cancel'])test('desktop '+mode,async t=>{
 const path=mkdtempSync(join(tmpdir(),'pc-test-'))
 t.after(()=>rmSync(path,{recursive:true,force:true}))
 const c=new AbortController()
 const result=desktop(job,c.signal,async()=>{},path)
 const {id}=operate(path,'take')
 assert.equal(operate(path,'take'),null)
 assert.equal(operate(path,'check',id),'active')
 if(mode==='cancel'){
  writeFileSync(join(path,id+'.lease'),'0')
  assert.throws(()=>operate(path,'done',id,'late'))
  c.abort()
  await assert.rejects(result)
 }else{
  assert.throws(()=>operate(path,mode,id,' '))
  operate(path,mode,id,'確認')
  assert.throws(()=>operate(path,mode,id,'再送'))
  assert.deepEqual(await result,{success:mode==='done',body:'確認'})
 }
 assert.throws(()=>operate(path,'check',id))
})
test('parallel admin operations are leased separately and require a result',async t=>{
 const path=mkdtempSync(join(tmpdir(),'office-v2-'))
 t.after(()=>rmSync(path,{recursive:true,force:true}))
 const c=new AbortController()
 const run=agent=>desktop({agent,desktopTask:true,roleName:agent,text:'確認'},c.signal,async()=>{},path)
 const pending=[run('analysis'),run('listing')]
 const a=operate(path,'take'),b=operate(path,'take')
 assert.notEqual(a.id,b.id)
 assert.equal(operate(path,'take'),null)
 operate(path,'blocked',a.id,'未取得')
 operate(path,'done',b.id,'再確認済み')
 assert.equal((await Promise.all(pending)).filter(r=>r.success).length,1)
})
