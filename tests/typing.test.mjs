import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,record,edit,pasted,pasteShortcut,blocked,correction} from '../client/app/write/typing.ts'
import {listenFrom,write} from '../client/app/write/voice.ts'
import {scoreTyping} from '../server/src/scoring.ts'
const dictate=(d,words)=>write(listenFrom(),d,words,'en-IN')

test('paste shortcuts, replacements and drop',()=>{
  for (const input of ['insertFromDrop','insertFromPaste','insertFromPasteAsQuotation']) assert.ok(blocked.test(input))
  assert.ok(!blocked.test('insertText'))
  for(const shortcut of [{key:'v',ctrlKey:true},{key:'V',metaKey:true},{key:'Insert',shiftKey:true}]) assert.ok(pasteShortcut(shortcut))
  assert.equal(pasteShortcut({key:'v',ctrlKey:false,metaKey:false,shiftKey:false}),false)
})
test('one corrected word is allowed and a rewritten sentence is not',()=>{
  assert.equal(pasted('I recieve it','I receive it','insertReplacementText'),false)
  assert.equal(pasted('it is alot','it is a lot','insertReplacementText'),false)
  assert.equal(pasted('we was late','Our whole family arrived late','insertReplacementText'),true)
  assert.ok(correction('receive') && !correction('this is a new sentence'))
  const d=empty()
  edit(d,'recieve','insertText');edit(d,'receive','insertReplacementText')
  // The log still covers every character, so the post is not refused as pasted.
  assert.ok(d.keystroke_log.filter(([,t])=>t==='c').length>=d.body.length)
})
test('undoing a deletion does not count as typing the text again',()=>{
  const d=empty(),text='abcde fghi'.repeat(10)
  for(let i=1;i<=text.length;i++)edit(d,text.slice(0,i),'insertText')
  edit(d,'','deleteContentBackward')
  edit(d,text,'historyUndo')
  assert.equal(d.keystroke_log.filter(([,t])=>'csn'.includes(t)).length,100)
  assert.equal(scoreTyping(d.keystroke_log,100).breakdown.removed,0)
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
test('undoing a typed change never brings back an older dictation',()=>{
  const d=empty()
  const type=text=>{for(let i=1;i<=text.length;i++)edit(d,text.slice(0,i),'insertText')}
  dictate(d,'we went home');d.voice_log=[[0,3]]
  const said=d.body
  // Backspaced away one letter at a time.
  for(let n=said.length-1;n>=0;n--)edit(d,said.slice(0,n),'deleteContentBackward')
  assert.deepEqual([d.used_voice,d.voice_log],[false,[]])
  type('Typed instead.')
  edit(d,'Typed instead','deleteContentBackward');edit(d,'Typed instead.','historyUndo')
  assert.deepEqual([d.used_voice,d.voice_log],[false,[]])
  // Clearing the typed text and undoing that is still typed text.
  edit(d,'','deleteContentBackward');edit(d,'Typed instead.','historyUndo')
  assert.equal(d.used_voice,false)
  // Undoing all the way back to the spoken words, in two steps, restores their pauses.
  edit(d,'','historyUndo');edit(d,said.slice(0,7),'historyUndo');edit(d,said,'historyUndo')
  assert.deepEqual([d.used_voice,d.voice_log],[true,[[0,3]]])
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
