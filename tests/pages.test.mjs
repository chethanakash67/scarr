import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkOrigin,elsewhere,trial} from '../client/host.mjs'
import {headingEnd,langOf,openingEnd,summaryOf,titleOf,trim} from '../client/app/title.ts'
import {approved,enough,topicPages} from '../client/app/topic-pages.ts'
import {tagNames,topics} from '../client/app/tags.ts'

test('a public site only starts with a real public address',()=>{
  assert.deepEqual(checkOrigin('https://example.com'),{origin:'https://example.com',warning:''})
  assert.equal(checkOrigin('https://Example.com/').origin,'https://example.com')
  assert.match(checkOrigin('https://scarr.onrender.com').warning,/your own domain/)
  for(const bad of [undefined,'','example.com','ftp://example.com','http://example.com','https://localhost','http://localhost:3000','https://127.0.0.1','https://192.168.1.4','https://[::1]',
    'https://me:secret@example.com','https://example.com/app','https://example.com/?a=1','https://example.com?','https://example.com/#x'])assert.throws(()=>checkOrigin(bad),/CLIENT_ORIGIN/,String(bad))
})
test('only known other addresses of the site are moved, and only pages',()=>{
  const env={CLIENT_ORIGIN:'https://example.com',RENDER_EXTERNAL_HOSTNAME:'scarr.onrender.com'}
  const go=(host,url='/post/1?a=b',method='GET',e=env)=>elsewhere({method,url,headers:{host}},e)
  assert.equal(go('scarr.onrender.com'),'https://example.com/post/1?a=b')
  assert.equal(go('WWW.example.com:443'),'https://example.com/post/1?a=b')
  assert.equal(go('scarr.onrender.com','/','HEAD'),'https://example.com/')
  for(const host of ['example.com','evil.test','example.com.evil.test','127.0.0.1:10000',undefined])assert.equal(go(host),null,String(host))
  for(const url of ['/api/posts','/api','/_next/static/x.js','http://evil.test/','*'])assert.equal(go('scarr.onrender.com',url),null,url)
  assert.equal(go('scarr.onrender.com','/apiary'),'https://example.com/apiary')
  assert.equal(go('scarr.onrender.com','/','POST'),null)
  assert.equal(go('scarr.onrender.com','/','GET',{...env,CLIENT_ORIGIN:'https://scarr.onrender.com'}),null)
  assert.equal(go('example.com','/','GET',{...env,CLIENT_ORIGIN:'https://www.example.com'}),'https://www.example.com/')
  assert.equal(go('www.localhost:3000','/','GET',{CLIENT_ORIGIN:'http://localhost:3000'}),null)
  assert.equal(go('scarr.onrender.com','/','GET',{...env,IS_PULL_REQUEST:'true'}),null)
  assert.equal(trial({IS_PULL_REQUEST:'true'}),true)
  // The live site says "false" here. If this ever became true, the whole site would leave the search results.
  for(const e of [{},{IS_PULL_REQUEST:'false'},{IS_PULL_REQUEST:''}])assert.equal(trial(e),false)
})
test('a story is named by its own first sentence',()=>{
  for(const [body,title] of [
    ['I missed the last bus home. Then it rained.','I missed the last bus home.'],
    ['Mr. Rao gave me the job on the spot. I cried.','Mr. Rao gave me the job on the spot.'],
    ['It was 5 a.m. when they called me. I ran.','It was 5 a.m. when they called me.'],
    ['Yes. I really did quit on the first day.','Yes. I really did quit on the first day.'],
    ['The repair cost me Rs. 4.5 lakh in the end. We paid.','The repair cost me Rs. 4.5 lakh in the end.'],
    ['My first interview\n\nI sat down and forgot my name.','My first interview'],
    ['“Never again,” I said to them. And I meant it.','“Never again,” I said to them.'],
    ['मैं पहली बार अकेले घूमने गया। बहुत मज़ा आया।','मैं पहली बार अकेले घूमने गया।'],
    ['نمت في المحطة تلك الليلة؟ نعم فعلت.','نمت في المحطة تلك الليلة؟'],
    ['  no capital or stop here at all','no capital or stop here at all']])assert.equal(titleOf(body),title)
  const long='word '.repeat(60)+'end. Next.'
  assert.ok([...titleOf(long)].length<=71);assert.match(titleOf(long),/word…$/)
  assert.equal(headingEnd(long),0);assert.equal(headingEnd('Only one sentence, and that is all there is.'),0)
  const body='The lift stopped between two floors.\n\nI met my best friend there.',end=headingEnd(body)
  assert.equal(body.slice(0,end),'The lift stopped between two floors.');assert.equal(openingEnd(body),end)
})
test('shortening never breaks a letter, an emoji or a very long word',()=>{
  const family='👨‍👩‍👧‍👦',telugu='నేను మొదటిసారి ఒంటరిగా ప్రయాణం చేశాను '
  assert.equal(trim(family.repeat(5),3),family.repeat(3)+'…')
  assert.equal(trim('a'.repeat(100),10),'a'.repeat(10)+'…')
  const cut=trim(telugu.repeat(6),70)
  assert.ok(telugu.repeat(6).startsWith(cut.slice(0,-1)));assert.match(cut,/\p{L}\p{M}*…$/u)
  assert.equal(trim('short',10),'short');assert.equal(trim('one two, three',8),'one two…')
})
test('the summary goes on after the title instead of repeating it',()=>{
  const rest='Then it rained for two hours and I had no umbrella with me, so I walked.'
  assert.equal(summaryOf('I missed the last bus home. '+rest),rest)
  assert.equal(summaryOf('I missed the last bus home. It rained.'),'I missed the last bus home. It rained.')
  assert.ok([...summaryOf('a '.repeat(3000))].length<=191)
})
test('a language is only named when the letters leave no doubt',()=>{
  assert.equal(langOf('నేను మొదటిసారి ఒంటరిగా ప్రయాణం చేశాను'),'te');assert.equal(langOf('நான் முதல் முறையாக'),'ta');assert.equal(langOf('ನಾನು ಮೊದಲ ಬಾರಿಗೆ'),'kn')
  for(const text of ['I went alone','मैं पहली बार','నేను went to the office and stayed there all day','123 🙂',''])assert.equal(langOf(text),undefined)
})
test('subject pages use real tags, point at each other and wait for approval',()=>{
  for(const [slug,t] of Object.entries(topicPages)){
    assert.match(slug,/^[a-z-]+$/);assert.ok(topics[t.tag],slug)
    for(const d of t.details)assert.ok(tagNames[d] && topics[t.tag].includes(d),slug+' '+d)
    for(const n of t.near)assert.ok(topicPages[n] && n!==slug)
    assert.ok(t.intro.length>80 && t.intro.length<220 && t.ask.endsWith('?') && t.first.length<=6)
    assert.ok(!['money','health'].includes(t.tag))
  }
  assert.equal(new Set(Object.values(topicPages).map(t=>t.title)).size,Object.keys(topicPages).length)
  assert.deepEqual([...approved('career, Travel,constructor,nope')],['career','travel']);assert.equal(approved(undefined).size,0)
  assert.equal(enough({stories:8,writers:3}),true)
  for(const n of [undefined,{stories:7,writers:7},{stories:50,writers:2}])assert.equal(enough(n),false)
})
