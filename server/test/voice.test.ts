import test from 'node:test'
import assert from 'node:assert/strict'
import {hesitations,scoreVoice,type Heard} from '../src/voice.ts'
import {scorePost} from '../src/score.ts'
import type {Stroke} from '../src/scoring.ts'

const voice=(log:readonly Heard[],body=plain)=>scorePost(body,[],log)
const plain='the train was late and nobody at the counter could explain why it had stopped outside town'
const beat=(n:number,gap:number,words=2):Heard[]=>Array.from({length:n},()=>[gap,words])

test('fillers and repeated words are counted, ordinary doubles are not',()=>{
  assert.equal(hesitations('Yeah, yeah I know'),2)
  assert.equal(hesitations('I was, I was going to the the shop'),2)
  assert.equal(hesitations('um you know it was, basically, fine'),3)
  assert.equal(hesitations('I know that that was very very far far away'),0)
  assert.equal(hesitations('मतलब मैं गया था'),1)
  assert.equal(hesitations(plain),0)
  assert.equal(hesitations(''),0)
})
test('each thinking pause adds points up to the limit',()=>{
  const score=(n:number)=>scoreVoice([...beat(50,400),...beat(n,1500,1)],plain)!.breakdown.pauses
  assert.equal(score(0),0)
  assert.ok(score(1)>0 && score(2)>score(1) && score(3)>score(2))
  assert.equal(score(30),1)
})
test('fillers add points without a limitless reward',()=>{
  const log=beat(50,400)
  const some=scoreVoice(log,plain+' um')!.breakdown.fillers,many=scoreVoice(log,plain+' um'.repeat(200))!.breakdown.fillers
  assert.ok(some>0 && some<1)
  assert.equal(many,1)
  // They lift a flat reading a little and never cost a fluent speaker anything.
  assert.ok(scoreVoice(log,plain+' um'.repeat(200))!.score-scoreVoice(log,plain)!.score<=10)
})
test('an even, unbroken reading scores well below natural speech',()=>{
  const reading=voice(beat(60,350))
  const talking=voice([...beat(20,300),[1800,1],...beat(10,600,1),[2500,2],...beat(20,250,3),[1300,1],...beat(5,500),[1100,2]],plain+' yeah yeah um')
  assert.ok(reading.score<=25,'reading '+reading.score)
  assert.ok(talking.score>=70,'talking '+talking.score)
})
test('typed and spoken parts are judged apart and counted by their share',()=>{
  const typed:Stroke[]=Array.from({length:600},()=>[180,'c']),log=[...beat(20,300),...beat(10,1800,1),...beat(20,700,3)]
  const alone=voice(log).score,mixed=scorePost(plain,typed,log)
  const {share}=(mixed.breakdown as unknown as {voice:{share:number}}).voice
  assert.ok(Math.abs(mixed.score-alone*share)<1,'even typing adds nothing: '+mixed.score)
  assert.equal(scorePost(plain,typed,[]).score,scorePost(plain,typed,null).score)
})
test('extreme logs stay between 0 and 100',()=>{
  for(const log of [[[0,1]],[[Number.MAX_SAFE_INTEGER,1]],beat(6000,0,200),beat(6000,5000,1)] as Heard[][]){
    const {score}=voice(log,'um '.repeat(1600))
    assert.ok(Number.isFinite(score) && score>=0 && score<=100)
  }
})
