import test from 'node:test'
import assert from 'node:assert/strict'
import {hesitations,scoreEntry,scoreVoice,type Heard} from '../src/voice.ts'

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
  const score=(n:number)=>scoreVoice([...beat(50,400),...beat(n,1500,1)],plain)!.pauses
  assert.equal(score(0),0)
  assert.ok(score(1)>0 && score(2)>score(1) && score(3)>score(2))
  assert.equal(score(30),40)
})
test('fillers add points without a limitless reward',()=>{
  const log=beat(50,400)
  const some=scoreVoice(log,plain+' um')!.fillers,many=scoreVoice(log,plain+' um'.repeat(200))!.fillers
  assert.ok(some>0 && some<20)
  assert.equal(many,20)
})
test('an even, unbroken reading scores well below natural speech',()=>{
  const reading=scoreEntry({score:0,breakdown:{}},0,beat(60,350),plain)
  const talking=scoreEntry({score:0,breakdown:{}},0,[...beat(20,300),[1800,1],...beat(10,600,1),[2500,2],...beat(20,250,3),[1300,1],...beat(5,500),[1100,2]],plain+' yeah yeah um')
  assert.ok(reading.score<=20,'reading '+reading.score)
  assert.ok(talking.score>=70,'talking '+talking.score)
})
test('typed and spoken parts count by their share, and typed posts are unchanged',()=>{
  const typing={score:80,breakdown:{removed:25}}
  assert.equal(scoreEntry(typing,500,[],plain),typing)
  const mixed=scoreEntry(typing,600,beat(50,600),plain) as {score:number,breakdown:{removed:number,voice:{share:number}}}
  assert.equal(mixed.breakdown.voice.share,.5)
  assert.equal(mixed.breakdown.removed,25)
  assert.ok(mixed.score>40 && mixed.score<80)
})
test('extreme logs stay between 0 and 100',()=>{
  for(const log of [[[0,1]],[[Number.MAX_SAFE_INTEGER,1]],beat(6000,0,200),beat(6000,5000,1)] as Heard[][]){
    const {score}=scoreEntry({score:100,breakdown:{}},0,log,'um '.repeat(1600))
    assert.ok(Number.isFinite(score) && score>=0 && score<=100)
  }
})
