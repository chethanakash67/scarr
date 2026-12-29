import test from 'node:test'
import assert from 'node:assert/strict'
import * as api from '../server/src/tags.ts'
import {tagNames,topics,isTag,cleanTags} from '../client/app/tags.ts'
import {kinds as offered,kindOf} from '../client/app/kinds.ts'
import {kinds as accepted} from '../server/src/kinds.ts'

test('the site offers the kinds of experience that the API accepts',()=>{
  assert.deepEqual(Object.keys(offered),[...accepted])
  assert.equal(accepted.length,6)
  assert.equal(kindOf('memory'),'memory')
  for(const value of ['','nope','toString',null,undefined,['memory']])assert.ok(!kindOf(value))
})

test('the site and the API offer the same topics and details',()=>{
  assert.deepEqual({...tagNames},{...api.tags})
  assert.deepEqual({...topics},{...api.topics})
  const used=new Set(Object.entries(topics).flatMap(([topic,details])=>[topic,...details]))
  assert.deepEqual([...used].sort(),Object.keys(tagNames).sort())
  for(const [topic,details] of Object.entries(topics)){
    assert.equal(new Set(details).size,details.length,topic)
    assert.ok(details.length>=5 && !details.some(tag=>topics[tag]),topic)
  }
  assert.ok(isTag('technical'))
  for(const value of ['','nope','toString',null,['technical']])assert.equal(isTag(value),false)
})
test('tags that posts already use keep a name',()=>{
  for(const tag of ['technical','career','interviews','education','business','money','family','relationships','friendship','life-lessons',
    'health','mental-health','sports','travel','food','creative','funny','challenges'])assert.ok(isTag(tag),tag)
})
test('drafts keep one topic and one detail that goes with it',()=>{
  assert.deepEqual(cleanTags('food'),['food'])
  assert.deepEqual(cleanTags(undefined),[])
  assert.deepEqual(cleanTags(['funny','nope','food','travel',null]),['food','funny'])
  assert.deepEqual(cleanTags(['technical','strategy','interviews']),['technical','interviews'])
  assert.deepEqual(cleanTags(['money','interviews']),['money'])
  assert.deepEqual(cleanTags(['interviews']),[])
})
test('the API accepts a topic, with or without a detail that goes with it',()=>{
  for(const good of [[],['money'],['money','strategy'],['interviews','technical'],['food','food']])assert.ok(api.tagsFit(good),good.join())
  for(const bad of [['interviews'],['food','travel'],['money','interviews'],['technical','interviews','projects']])assert.equal(api.tagsFit(bad),false,bad.join())
  assert.deepEqual(api.inOrder(['interviews','technical','interviews']),['technical','interviews'])
})
test('typing part of a tag name finds the tag',()=>{
  assert.deepEqual(api.tagsMatching('TECH'),['technical'])
  assert.deepEqual(api.tagsMatching('health'),['health','mental-health'])
  assert.deepEqual(api.tagsMatching('fitness'),['sports'])
  for(const q of ['','te','zzz'])assert.deepEqual(api.tagsMatching(q),[])
})
