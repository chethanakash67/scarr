import test from 'node:test'
import assert from 'node:assert/strict'
import {edit,empty} from '../client/app/write/typing.ts'
import {align,hear,listenFrom,settle,write} from '../client/app/write/voice.ts'

// Speaks like the browser does: words arrive one by one, then the phrase is final.
// A number is a silence in milliseconds and '|' is where the service ends a phrase.
function speak(script,{lang='en-IN',body='',stop=true}={}){
  const d=empty(),ear=listenFrom()
  d.body=body
  let now=1000,phrase=[]
  const end=()=>{if(phrase.length)assert.ok(write(ear,d,phrase.join(' '),lang));phrase=[]}
  for(const part of script.split(/\s+/).filter(Boolean)){
    if(/^\d+ms$/.test(part)){now+=parseInt(part)-300;continue}
    if(part==='|'){end();continue}
    phrase.push(part);now+=300
    hear(ear,d,phrase.join(' '),now)
  }
  end()
  if(stop)settle(ear,d,lang)
  return {text:d.body,log:d.voice_log,d,ear}
}
test('silences become commas and full stops with capitals',()=>{
  assert.equal(speak('i went to the station | 2500ms nobody was there').text,'I went to the station. Nobody was there.')
  assert.equal(speak('i went to the station | 1000ms nobody was there').text,'I went to the station, nobody was there.')
  assert.equal(speak('i went to the station | 400ms by bus').text,'I went to the station by bus.')
  assert.equal(speak('after lunch 1000ms we walked home').text,'After lunch, we walked home.')
  assert.equal(speak('we walked home 2000ms my brother cooked').text,'We walked home. My brother cooked.')
})
test('a pause to think does not cut a sentence apart',()=>{
  assert.equal(speak('then i saw the 3000ms biggest dog').text,'Then I saw the biggest dog.')
  assert.equal(speak('then i saw the | 3000ms biggest dog').text,'Then I saw the biggest dog.')
  assert.equal(speak('i wanted to leave | 2500ms because it was late').text,'I wanted to leave, because it was late.')
})
test('questions, contractions and spoken marks',()=>{
  assert.equal(speak('what is your name | 2000ms i dont know').text,'What is your name? I don’t know.')
  assert.equal(speak('when i was young i swam').text,'When I was young I swam.')
  assert.equal(speak('hello comma how are you question mark im fine full stop').text,'Hello, how are you? I’m fine.')
  assert.equal(speak('first part new line second part').text,'First part\nSecond part.')
  assert.equal(speak('she forgot the comma there').text,'She forgot the comma there.')
  assert.equal(speak('it was a full stop for us').text,'It was a full stop for us.')
})
test('text the service already punctuated is kept, and typed text is not changed',()=>{
  assert.equal(speak('Hello there. How are you?').text,'Hello there. How are you?')
  assert.equal(speak('The mic added this sentence.',{body:'I typed this.'}).text,'I typed this. The mic added this sentence.')
  assert.equal(speak('and spoke this',{body:'I typed this'}).text,'I typed this and spoke this.')
  assert.equal(speak('new words',{body:'Typed.\n'}).text,'Typed.\nNew words.')
})
test('other languages use their own full stop',()=>{
  assert.equal(speak('मैं घर गया | 2500ms वहाँ कोई नहीं था',{lang:'hi-IN'}).text,'मैं घर गया। वहाँ कोई नहीं था।')
  assert.equal(speak('నేను ఇంటికి వెళ్ళాను | 2500ms అక్కడ ఎవరూ లేరు',{lang:'te-IN'}).text,'నేను ఇంటికి వెళ్ళాను. అక్కడ ఎవరూ లేరు.')
})
test('the log has silences and counts, never words, and matches what was said',()=>{
  const {log,text}=speak('i went to the 1500ms station | 2500ms nobody was there')
  assert.equal(log.reduce((n,[,w])=>n+w,0),8)
  assert.deepEqual(log.map(([gap])=>gap),[0,300,300,300,1500,2500,300,300])
  assert.ok(!/[a-z]/i.test(JSON.stringify(log)))
  assert.equal(text.split(' ').length,8)
})
test('one update can finish a phrase and begin the next',()=>{
  const d=empty(),ear=listenFrom()
  hear(ear,d,'we left early',1000)
  hear(ear,d,'we left early the road',3500)
  write(ear,d,'we left early','en-IN')
  assert.equal(ear.heard,2)
  hear(ear,d,'the road was wet',4100)
  write(ear,d,'the road was wet','en-IN');settle(ear,d,'en-IN')
  assert.equal(d.body,'We left early. The road was wet.')
  assert.equal(d.voice_log.reduce((n,[,w])=>n+w,0),7)
})
test('a final phrase with fewer words than the guesses keeps the next pause in place',()=>{
  const d=empty(),ear=listenFrom()
  hear(ear,d,'we can not go',1000)
  write(ear,d,'we cannot go','en-IN');align(ear,'')
  hear(ear,d,'nobody',3500);hear(ear,d,'nobody came',3800)
  write(ear,d,'nobody came','en-IN');align(ear,'');settle(ear,d,'en-IN')
  assert.equal(d.body,'We cannot go. Nobody came.')
})
test('deleted speech is not counted with what is said next, and undo brings it back',()=>{
  const {d}=speak('we went 2000ms home')
  const said=d.body,log=structuredClone(d.voice_log)
  edit(d,'','deleteContentBackward')
  assert.deepEqual(d.voice_log,[])
  edit(d,said,'historyUndo')
  assert.deepEqual(d.voice_log,log)
  assert.equal(d.used_voice,true)
  edit(d,'','deleteContentBackward')
  const ear=listenFrom()
  hear(ear,d,'something else',9000);write(ear,d,'something else','en-IN');settle(ear,d,'en-IN')
  assert.deepEqual(d.voice_log,[[0,2]])
})
test('the limit holds and closing marks never exceed it',()=>{
  const d=empty(),ear=listenFrom()
  d.body='x'.repeat(4995)
  assert.equal(write(ear,d,'too long to fit','en-IN'),false)
  assert.equal(d.body.length,4995)
  assert.ok(write(ear,d,'okay','en-IN'))
  settle(ear,d,'en-IN')
  assert.equal(d.body.length,5000)
})
