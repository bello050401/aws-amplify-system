import test from 'node:test'
import assert from 'node:assert/strict'
import {greetingOnly,responseOnly} from './office-device.mjs'
test('standalone greetings only',()=>{
 for(const text of ['こんにちわ','こんにちは！','こんばんは','hello'])assert(greetingOnly(text))
 for(const text of ['こんにちは、機能を追加して','こんにちわ\n修正',''])assert(!greetingOnly(text))
})
test('unchanged answers distinguish work from questions',()=>{
 assert.match(responseOnly('どういう機能？','説明'),/回答のみ/)
 assert.throws(()=>responseOnly('テストを作成して','回答'))
 assert.throws(()=>responseOnly('質問',' '))
})
import {requested,eligible} from './office-release.mjs'
test('only a direct owner instruction permits release',()=>{
 const job={agent:'dev',directOwner:true,text:'表示修正して\n本番反映'}
 assert(requested(job))
 for(const change of [{agent:'analysis'},{directOwner:false},{directOwner:undefined},{text:'本番反映しない'},{text:'例文\n本番反映'},{text:'本番反映？'},{text:'こんにちは'}])assert(!requested({...job,...change}))
 assert(eligible(['components/office/Office.tsx']))
 for(const f of ['lib/office/devices.ts','components/office/OfficeMail.tsx','amplify.yml','lib/../scripts/x.ts','app/api/office/route.ts'])assert(!eligible([f]))
})
