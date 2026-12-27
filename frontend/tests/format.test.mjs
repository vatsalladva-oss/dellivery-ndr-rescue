import {test} from 'node:test'
import assert from 'node:assert/strict'
import {num,pretty,pageCount,time} from '../src/format.ts'
test('unavailable is distinct from zero',()=>{assert.equal(num(null),'—');assert.equal(num(0,'%'),'0%')})
test('language and outcome labels',()=>{assert.equal(pretty('ta'),'Tamil');assert.equal(pretty('rto'),'RTO')})
test('pagination and IST',()=>{assert.equal(pageCount(21),2);assert.match(time('2026-01-01T12:00Z'),/17:30/)})
