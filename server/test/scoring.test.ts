import test from 'node:test'
import assert from 'node:assert/strict'
import {enough,scoreTyping,type Stroke} from '../src/scoring.ts'
import {scorePost} from '../src/score.ts'
import {writers} from './writers.ts'

const even=(n:number,gap=180):Stroke[]=>Array.from({length:n},()=>[gap,'c'])
const all=writers(),of=(name:keyof typeof all)=>scorePost(all[name].body,all[name].log,all[name].heard)

test('people who write in different ways all do well',()=>{
  for(const name of ['Fluent, no deletions','Normal, with corrections','Slow, one finger','Long pauses to think','Phone, swiping words','Dictated','Half typed, half dictated','Short story, 90 characters'] as const){
    const {score,breakdown}=of(name)
    assert.ok(!('insufficient' in breakdown),name)
    assert.ok(score>=70,name+' '+score)
  }
})
test('writing without corrections is not marked down',()=>{
  assert.ok(of('Fluent, no deletions').score>=of('Normal, with corrections').score-10)
  assert.equal(scoreTyping(all['Fluent, no deletions'].log)!.breakdown.revision,0)
})
test('typing junk and deleting it gains next to nothing',()=>{
  const plain=of('Even pace, no thinking').score,junk=of('Even pace, then junk typed and deleted').score
  assert.ok(plain<20,'plain '+plain)
  assert.ok(junk-plain<20,'junk '+junk)
  // However much is deleted in one place, it is one place.
  const one=scoreTyping([...even(200),...Array<Stroke>(5).fill([90,'b']),...even(20)])!.breakdown.revision
  assert.equal(scoreTyping([...even(200),...Array<Stroke>(150).fill([90,'b']),...even(20)])!.breakdown.revision,one)
})
test('speed does not matter until no hand could do it',()=>{
  const varied=(k:number)=>scoreTyping(all['Fluent, no deletions'].log.map(([g,t]):Stroke=>[g*k,t]))!
  assert.ok(Math.abs(varied(1).score-varied(3).score)<=15)
  assert.equal(varied(1).breakdown.penalty,0)
  assert.equal(scoreTyping(all['Faster than hands can type'].log)!.breakdown.penalty,60)
})
test('letters that arrive together are one action, and an autocorrected word is no rework',()=>{
  const word=(gap:number):Stroke[]=>[[gap,'c'],[0,'c'],[0,'c'],[0,'c'],[0,'c']]
  const swiped=Array.from({length:80},(_,i)=>word(400+i%7*120)).flat()
  const fixed=[...swiped,[600,'b'],[0,'b'],[0,'c'],[0,'c'],...word(500)] as Stroke[]
  assert.equal(scoreTyping(fixed)!.breakdown.revision,0)
  assert.equal(scoreTyping(swiped)!.breakdown.penalty,0)
  // Letters composed by an input method replace each other as they grow.
  const composed=Array.from({length:120},(_,i):Stroke[]=>[[150+i%5*90,'b'],[1,'c'],[1,'c']]).flat()
  assert.equal(scoreTyping(composed)!.breakdown.revision,0)
})
test('too little to judge is said, not scored',()=>{
  assert.equal(scoreTyping([]),null)
  assert.equal(scoreTyping(even(enough-1)),null)
  assert.ok(scoreTyping(even(enough)))
  for(const r of [of('Short story, swiped'),scorePost('x'.repeat(90),[],null),scorePost('x'.repeat(90),[],[[0,3]])]){
    assert.deepEqual([r.score,(r.breakdown as {insufficient?:boolean}).insufficient],[0,true])
  }
  // One known half is enough when it covers most of the text.
  assert.ok(!('insufficient' in scorePost('x',even(300),[[0,2]]).breakdown))
})
test('refused pastes and bursts after leaving the page cost points, up to a limit',()=>{
  const human=all['Fluent, no deletions'].log,penalty=(log:Stroke[])=>scoreTyping([...human,...log])!.breakdown.penalty
  assert.deepEqual([1,2,3,9].map(n=>penalty(Array<Stroke>(n).fill([200,'p']))),[5,10,15,15])
  assert.equal(penalty([[0,'f'],[500,'g'],...even(40,40)]),0)
  assert.equal(penalty([[0,'f'],[500,'g'],...even(41,40)]),5)
})
test('there is no lowest score, and extreme logs stay in range',()=>{
  assert.equal(scoreTyping(even(300))!.score,0)
  for(const log of [even(300,0),even(300,Number.MAX_SAFE_INTEGER),Array<Stroke>(300).fill([5,'b']),Array<Stroke>(20000).fill([9,'s'])]){
    const r=scoreTyping(log);if(r)assert.ok(Number.isFinite(r.score) && r.score>=0 && r.score<=100)
  }
})
