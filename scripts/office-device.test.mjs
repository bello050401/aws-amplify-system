import test from 'node:test'
import assert from 'node:assert/strict'
import {greetingOnly,responseOnly} from './office-device.mjs'
test('standalone greetings only',()=>{
 for(const text of ['こんにちわ','こんにちは！','こんばんは','hello'])assert(greetingOnly(text))
 for(const text of ['こんにちは、機能を追加して','こんにちわ\n修正',''])assert(!greetingOnly(text))
})
test('unchanged answers distinguish work from questions',()=>{
 assert.match(responseOnly('どういう機能？','説明'),/回答のみ/)
 assert.throws(()=>responseOnly('テストを作成して','回答','CHANGE'))
 assert.throws(()=>responseOnly('質問',' '))
})
import {requested,eligible} from './office-release.mjs'
test('only a direct owner instruction permits release',()=>{
 const job={agent:'dev',directOwner:true,intent:'CHANGE',text:'表示修正して\n本番反映'}
 assert(requested(job))
 for(const change of [{agent:'analysis'},{directOwner:false},{directOwner:undefined},{text:'本番反映しない'},{text:'例文\n本番反映'},{text:'本番反映？'},{text:'こんにちは',intent:'ANSWER'}])assert(!requested({...job,...change}))
 assert(eligible(['components/office/Office.tsx']))
 for(const f of ['lib/office/devices.ts','components/office/OfficeMail.tsx','amplify.yml','lib/../scripts/x.ts','app/api/office/route.ts'])assert(!eligible([f]))
})

test('normal change requests include publication by default, questions and holds do not',()=>{
 const allowed=text=>requested({agent:'dev',directOwner:true,intent:'CHANGE',text})
 for(const text of ['表示を直して','在庫の点数も追加','文字を大きくして','ボタンを押せるようにして','修正お願いします','バグを直してほしい'])assert(allowed(text),text)
 for(const text of ['修正方法を教えて','変更できますか？','修正して。公開しないで','変更してステージングまでだけ','ここを直して。本番反映不要','直して。プレビューのみ','修正例文'])assert(!allowed(text),text)
 assert.match(responseOnly('変更できますか？','はい'),/回答のみ/)
})

test('intent is scoped to the direct owner, no magic wording',()=>{
 const job={agent:'dev',directOwner:true,intent:'CHANGE',text:'一覧の金額をもっと見やすく'}
 assert(requested(job))
 for(const change of [{intent:'PREVIEW'},{intent:'ANSWER'},{intent:'unknown'},{directOwner:false},{text:'修正して。公開は保留'}])assert(!requested({...job,...change}))
})

test('fail closed on absent intent and missing requested edits',()=>{
 for(const text of ['変更について相談したい','修正は不要です','表示を直して'])assert(!requested({agent:'dev',directOwner:true,text}))
 assert.throws(()=>responseOnly('修正して公開は保留','未変更','PREVIEW'))
})

import {retryPoll} from './office-device.mjs'
test('brief poll outages retain an active attempt, cancellation or expiry stops it',()=>{
 const active={controller:new AbortController()}
 assert(retryPoll(active,0,35000))
 assert(!retryPoll(active,0,66000))
 assert(!retryPoll(null,0,30000))
 active.controller.abort()
 assert(!retryPoll(active,0,30000))
})

import {renewWatch} from './office-device.mjs'
test('stalled renewal cancels independently of polling',async()=>{
 const active={controller:new AbortController()}
 renewWatch(active,Date.now(),10)
 await new Promise(resolve=>setTimeout(resolve,35))
 assert(active.controller.signal.aborted)
})

import {workKey} from './office-device.mjs'
test('new inline answer gets an isolated worktree, retries reuse the same key',()=>{
 const first={id:'a'.repeat(64),text:'質問'}
 const next={...first,text:first.text+'\n追加回答：改善してください'}
 assert.equal(workKey(first),first.id)
 assert.notEqual(workKey(next),first.id)
 assert.equal(workKey(next),workKey({...next,attempt:'retry'}))
 assert.notEqual(workKey({...next,text:next.text+'\n追加回答：続き'}),workKey(next))
})
