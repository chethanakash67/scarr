import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,record,edit,dictate,pasted,pasteShortcut,blocked} from '../client/app/write/typing.ts'
import {scoreTyping} from '../server/src/scoring.ts'

test('paste shortcuts, replacements and drop',()=>{
  for (const input of ['insertReplacementText','insertFromDrop','insertFromPaste','insertFromPasteAsQuotation']) assert.ok(blocked.test(input))
  assert.ok(!blocked.test('insertText'))
  for(const shortcut of [{key:'v',ctrlKey:true},{key:'V',metaKey:true},{key:'Insert',shiftKey:true}]) assert.ok(pasteShortcut(shortcut))
  assert.equal(pasteShortcut({key:'v',ctrlKey:false,metaKey:false,shiftKey:false}),false)
})
test('text arriving all at once counts as pasted, whatever the browser calls it',()=>{
  const long='x'.repeat(51)
  assert.equal(pasted('start ','start '+long,'insertText'),true)
  assert.equal(pasted('','short','insertFromPaste'),true)
  assert.equal(pasted('',long,undefined),true)
  assert.equal(pasted('start end','start '+long+' end','insertCompositionText'),true)
  for(const [prev,next,type] of [['','a','insertText'],['recog','recognition ','insertCompositionText'],['',long,'historyUndo'],[long,'','deleteContentBackward'],[long,long+'y','insertText']])
    assert.equal(pasted(prev,next,type),false)
  // Speech from a phone keyboard gains capitals and punctuation at the end.
  const spoken='i went to the station and waited for almost two hours before anyone told us the news'
  const tidy='I went to the station, and waited for almost two hours before anyone told us the news.'
  assert.equal(pasted(spoken,tidy,'insertCompositionText'),false)
  assert.equal(pasted(spoken,tidy,'insertText'),true)
})
test('letters never appear in the stored event log',()=>{
  const d=empty()
  edit(d,'Zé!\n','insertText')
  edit(d,'Zé!','deleteContentBackward')
  edit(d,'Z!','deleteContentForward')
  assert.deepEqual(d.keystroke_log.map(x=>x[1]),['c','c','s','n','b','d'])
  assert.ok(!JSON.stringify(d.keystroke_log).includes('Z'))
})
test('draft round trip retains timing, category log and voice marker',()=>{
  const d=empty()
  record(d,'c',1000);record(d,'p',1150)
  dictate(d,'Hello')
  const restored=JSON.parse(JSON.stringify(d))
  record(restored,'g',1300)
  assert.equal(restored.used_voice,true)
  assert.deepEqual(restored.keystroke_log,[[0,'c'],[150,'p'],[150,'g']])
})
test('the voice marker goes once every dictated word is deleted',()=>{
  const d=empty()
  dictate(d,'Hello there')
  edit(d,'Hello','deleteContentBackward')
  assert.equal(d.used_voice,true)
  edit(d,'','deleteContentBackward')
  assert.equal(d.used_voice,false)
  assert.ok(d.keystroke_log.length)
  edit(d,'Typed','insertText')
  assert.equal(d.used_voice,false)
  edit(d,'','deleteContentBackward')
  edit(d,'Hello there','historyUndo')
  assert.equal(d.used_voice,true)
})
test('voice never fabricates typing and respects the Unicode limit',()=>{
  const d=empty()
  assert.ok(dictate(d,'𐐀'.repeat(5000)))
  assert.ok(!dictate(d,'more'))
  assert.equal([...d.body].length,5000)
  assert.equal(scoreTyping(d.keystroke_log,5000).score,0)
})
test('log is capped even after more edits',()=>{
  const d=empty()
  for(let i=0;i<20100;i++)record(d,'c',1000+i*120)
  assert.equal(d.keystroke_log.length,20000)
  assert.ok(Number.isFinite(scoreTyping(d.keystroke_log,4000).score))
})
