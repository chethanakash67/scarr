import test from 'node:test'
import assert from 'node:assert/strict'
import {scoreTyping, type Stroke} from '../src/scoring.ts'

const even = (n:number, gap=180):Stroke[] => Array.from({length:n},()=>[gap,'c'])
const human: Stroke[] = Array.from({length:20},()=>[
  ...even(10,130), [260,'b'], ...even(9,210), [120,'s'], [2200,'c']
] as Stroke[]).flat()
test('varied, measured typing with corrections and thought',()=>{
  assert.equal(scoreTyping(human,400).score,100)
})
test('robotic timing scores no rhythm or sentence points',()=>{
  assert.equal(scoreTyping(even(100),100).score,35)
})
test('each rejected paste costs five session points down to zero',()=>{
  for(const n of [1,2,3,4]) {
    const log = [...human,...Array<Stroke>(n).fill([200,'p'])]
    assert.equal(scoreTyping(log,400).breakdown.session,Math.max(0,15-n*5))
  }
})
test('no deletions gives five editing points',()=>{
  assert.equal(scoreTyping(human.filter(([,t])=>t!=='b'),400).breakdown.editing,5)
})
test('focus pairs penalize only bursts of more than forty',()=>{
  for(const n of [40,41]) assert.equal(scoreTyping([[0,'f'],[500,'g'],...even(n,40)],n).breakdown.session,n===40?15:12)
})
test('original idle gaps excluded from WPM, clipped for rhythm',()=>{
  const a=scoreTyping([...even(9,500),[7000,'c']],10)
  assert.equal(a.breakdown.speed,15)
  assert.ok(scoreTyping([...even(9,500),[5000,"c"]],10).breakdown.speed < 15)
  assert.equal(a.breakdown.rhythm,scoreTyping([...even(9,500),[5000,'c']],10).breakdown.rhythm)
})
test('no typing evidence and lower clip',()=>{
  assert.equal(scoreTyping([],100).score,0)
  assert.deepEqual(scoreTyping(even(90,0),90),scoreTyping(even(90,30),90))
})
test('long uninterrupted sessions lose five points',()=>{
  assert.equal(scoreTyping(even(301),301).breakdown.session,10)
})
test('editing boundaries count both deletion directions',()=>{
  for(const [n,points] of [[3,25],[25,25],[26,18],[50,18],[51,10]]){
    const log:Stroke[]=[...even(100),...Array<Stroke>(n).fill([100,'d'])]
    assert.equal(scoreTyping(log,100).breakdown.editing,points)
  }
})
test('median sentence pause scales proportionately',()=>{
  const log:Stroke[]=[...even(5,100),[100,'s'],[150,'c']]
  assert.equal(scoreTyping(log,7).breakdown.sentences,10)
})
test('population CV and speed interpolate inside their bands',()=>{
  const log:Stroke[]=[[0,'c'],[55,'c'],[145,'c'],[55,'c'],[145,'c']]
  assert.ok(Math.abs(scoreTyping(log,5).breakdown.rhythm-12.5)<1e-8)
  assert.equal(scoreTyping(log,5).breakdown.speed,0)
  assert.equal(scoreTyping(even(10,100),10).breakdown.speed,11.25)
})
