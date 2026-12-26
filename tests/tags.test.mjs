import test from 'node:test'
import assert from 'node:assert/strict'
import {tags,tagsMatching} from '../server/src/tags.ts'
import {tagNames,isTag} from '../client/app/tags.ts'

test('the site and the API offer the same experience tags',()=>{
  assert.deepEqual({...tagNames},{...tags})
  assert.ok(isTag('technical'))
  for(const value of ['','nope','toString',null,['technical']])assert.equal(isTag(value),false)
})
test('typing part of a tag name finds the tag',()=>{
  assert.deepEqual(tagsMatching('TECH'),['technical'])
  assert.deepEqual(tagsMatching('health'),['health','mental-health'])
  assert.deepEqual(tagsMatching('fitness'),['sports'])
  for(const q of ['','te','zzz'])assert.deepEqual(tagsMatching(q),[])
})
