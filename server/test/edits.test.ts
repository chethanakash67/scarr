import {test} from 'node:test'
import assert from 'node:assert/strict'
import {added} from '../src/edits.ts'
test('only characters that were not kept count as added',()=>{
  assert.equal(added('same','same'),0)
  assert.equal(added('one two three','one three'),0)
  assert.equal(added('burned the milk, six cups','spilled the milk, nine cups'),8)
  assert.equal(added('','abc'),3)
  assert.equal(added('tea 🙂','tea 🙂🙂'),1)
  assert.equal(added('ab'.repeat(2500),'cd'.repeat(2500)),5000)
})
