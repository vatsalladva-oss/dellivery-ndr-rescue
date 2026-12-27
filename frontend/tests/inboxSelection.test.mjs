import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inboxSelection} from '../src/inboxSelection.ts'

test('taking over the initial conversation keeps it open when the queue changes',()=>{
  const selected=inboxSelection(0,[{id:11},{id:22}])
  assert.equal(selected,11)
  assert.equal(inboxSelection(selected,[{id:22}]),11)
  assert.equal(inboxSelection(selected,[]),11)
  assert.equal(inboxSelection(selected,undefined),11)
})

test('explicit selection wins until a search, filter or page change clears it',()=>{
  const queue=[{id:11},{id:22}]
  assert.equal(inboxSelection(22,queue),22)
  assert.equal(inboxSelection(0,queue),11)
  assert.equal(inboxSelection(0,[]),undefined)
})
