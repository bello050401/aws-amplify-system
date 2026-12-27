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