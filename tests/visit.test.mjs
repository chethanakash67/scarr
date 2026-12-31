import {test} from 'node:test'
import assert from 'node:assert/strict'
import {opened,over,resume,sourceOf,touch} from '../client/app/visit.ts'
import * as web from '../client/app/sitemap-limits.ts'
import * as api from '../server/src/sitemap-limits.ts'

const start=Date.parse('2026-05-01T10:00:00Z'),minute=60000
const load=(saved,more={})=>resume(saved,{now:start,how:'navigate',referrer:'https://www.google.com/',host:'scarr.test',path:'/post/a',search:'',...more})
/** Opens pages one after another and gives back what was counted, without the plain views. */
function walk(v,...pages){
  const all=[];let now=start
  for(const p of pages){
    const [page,id='']=p.split(':');now+=1000
    const counts=opened(v,{page,id,path:page==='story'?'/post/'+id:'/'+page,now})
    assert.equal(counts[0].name,'view');all.push(...counts.slice(1).map(e=>[e.name,e.page,e.detail].join(' ')))
  }
  return all
}
const visit='visit story search',on='went_on story search'

test('a second story is a different one, and counts once in a visit',()=>{
  assert.deepEqual(walk(load(null),'story:a','stories','story:b','stories','story:a'),[visit,on])
  assert.deepEqual(walk(load(null),'story:a','story:a','story:a'),[visit])
  assert.deepEqual(walk(load(null),'story:a','story:b','story:c','story:d','story:b'),[visit,on])
  assert.deepEqual(walk(load(null,{path:'/home'}),'home','story:a','home','story:a','story:b'),['visit home search','went_on home search'])
})
test('which stories were opened is forgotten when it is no longer needed, and is never counted',()=>{
  const v=load(null);walk(v,'story:a');assert.equal(v.first,'a')
  const counts=opened(v,{page:'story',id:'b',path:'/post/b',now:start+9000})
  assert.equal(v.first,undefined);assert.ok(!('first' in JSON.parse(JSON.stringify(v))))
  for(const e of counts)assert.deepEqual(Object.keys(e).filter(k=>!['name','page','detail','day'].includes(k)),[])
})
test('a refresh and going back continue a visit, with the source it began with',()=>{
  let v=load(null);walk(v,'story:a');v.open=false
  for(const how of ['reload','back_forward']){v=load(JSON.parse(JSON.stringify(v)),{how,now:start+minute});assert.deepEqual(walk(v,'story:a'),[]);v.open=false}
  v=load(v,{how:'navigate',referrer:'https://scarr.test/stories',path:'/post/b'});assert.deepEqual(walk(v,'story:b'),[on]);v.open=false
  v=load(v,{how:'reload',path:'/post/c'});assert.deepEqual(walk(v,'story:c'),[])
})
test('coming from another site begins a new visit',()=>{
  const v=load(null);walk(v,'story:a');v.open=false
  assert.deepEqual(walk(load(v,{referrer:'https://news.test/',path:'/post/b'}),'story:b'),['visit story link'])
  assert.deepEqual(walk(load(v,{referrer:'',path:'/post/b'}),'story:b'),['visit story direct'])
})
test('a visit is over after half an hour away or a day, and nobody knows what brought the visitor back',()=>{
  const v=load(null);walk(v,'story:a')
  assert.equal(over(v,v.seen+30*minute),false);assert.equal(over(v,v.seen+30*minute+1),true)
  assert.equal(over({...v,seen:v.began+25*60*minute},v.began+25*60*minute),true)
  const later=v.seen+31*minute
  assert.deepEqual(opened(v,{page:'story',id:'b',path:'/post/b',now:later}).slice(1),[{name:'visit',page:'story',detail:'unknown',day:'2026-05-01'}])
  const old=load(null);walk(old,'story:a');old.open=false
  assert.equal(load(old,{how:'reload',now:later}).source,'unknown')
  assert.deepEqual(load(old,{how:'reload',now:later}).read,[])
})
test('a visit that is over stays over, however the visitor moves on, and forgets its stories',()=>{
  const v=load(null);walk(v,'story:a');v.read.push('a');const seen=v.seen
  touch(v,seen+20*minute);assert.equal(v.seen,seen+20*minute);assert.equal(v.first,'a')
  touch(v,seen+51*minute);assert.deepEqual([v.first,v.read],[undefined,[]]);assert.ok(!JSON.stringify(v).includes('"a"'))
  touch(v,seen+52*minute);assert.ok(over(v,seen+52*minute));v.open=false
  const refreshed=load(JSON.parse(JSON.stringify(v)),{how:'reload',now:seen+52*minute}),clicked=JSON.parse(JSON.stringify(v))
  assert.equal(refreshed.source,'unknown')
  assert.deepEqual(opened(clicked,{page:'story',id:'b',path:'/post/b',now:seen+52*minute}).slice(1).map(e=>e.name+' '+e.detail),['visit unknown'])
})
test('a visit that began on a page that failed is counted if that page appears after all, and not otherwise',()=>{
  const v=load(null);assert.deepEqual(walk(v,'story:a'),[visit],'the same address, after trying again')
  assert.deepEqual(walk(load(null,{path:'/post/missing'}),'story:a','story:b'),[])
  const failed=load(null);failed.open=false
  assert.deepEqual(walk(load(failed,{how:'reload'}),'story:a'),[visit],'refreshed: still from the search engine')
})
test('a tab that was copied, or opened from Scarr, is not one more visit',()=>{
  const v=load(null);walk(v,'story:a')
  assert.deepEqual(walk(load(v,{how:'reload'}),'story:a','story:b'),[],'the first tab still has it')
  assert.deepEqual(walk(load(null,{referrer:'https://scarr.test/stories'}),'story:a','story:b'),[])
  assert.deepEqual(walk(load(null,{how:'reload'}),'story:a','story:b'),[],'a browser that keeps nothing')
})
test('the day stays the one the visit began on',()=>{
  const v=load(null,{now:Date.parse('2026-05-01T23:59:50Z')})
  assert.equal(opened(v,{page:'story',id:'a',path:'/post/a',now:Date.parse('2026-05-01T23:59:51Z')})[1].day,'2026-05-01')
  assert.equal(opened(v,{page:'story',id:'b',path:'/post/b',now:Date.parse('2026-05-02T00:05:00Z')})[1].day,'2026-05-01')
})
test('only real search engines count as search, and adverts are kept apart',()=>{
  for(const [from,want] of [['https://www.google.com/','search'],['https://www.google.co.in/','search'],['https://google.de/','search'],['https://www.google.com.au/','search'],['https://www.bing.com/search?q=x','search'],
    ['https://duckduckgo.com/','search'],['https://in.search.yahoo.com/','search'],['https://search.brave.com/','search'],['https://www.ecosia.org/','search'],['https://yandex.ru/','search'],['https://www.baidu.com/','search'],
    ['https://mail.google.com/','link'],['https://docs.google.com/','link'],['https://news.google.com/','link'],['https://google.evil.com/','link'],['https://www.google.com.evil.test/','link'],['https://notgoogle.com/','link'],['https://bing.com.evil.test/','link'],
    ['https://mail.yahoo.com/','link'],['https://chatgpt.com/','link'],['https://www.linkedin.com/','link'],['http://blog.test/','link'],['android-app://com.linkedin.android/','link'],
    ['android-app://com.google.android.googlequicksearchbox/','unknown'],['about:client','unknown'],['nonsense','unknown'],['','direct']])assert.equal(sourceOf(from),want,from)
  for(const q of ['?gclid=1','?gbraid=1','?wbraid=1','?msclkid=1','?utm_source=x&utm_medium=cpc','?utm_medium=PPC','?utm_medium=paid_social','?utm_medium=display'])for(const from of ['https://www.google.com/',''])assert.equal(sourceOf(from,q),'paid',q)
  for(const q of ['','?fbclid=1','?utm_medium=email','?utm_medium=social','?utm_medium=unpaid'])assert.equal(sourceOf('https://www.google.com/',q),'search',q)
})
test('the website and the API agree on which sitemap files can exist',()=>{
  assert.equal(web.lastFile,api.lastFile);assert.equal(web.mostEntries,50000)
  for(const n of [1,9,99,999,9999,10000,10001,49999,50000])assert.ok(web.fileNumber(String(n))===n && api.fileNumber.test(String(n)),String(n))
  assert.equal(web.fileNumber('50001'),undefined)
  for(const bad of ['0','-1','1.5','01','0001','','x','1x','1e3','0x10',' 1','1 ','१','99999','100000','9'.repeat(400)]){
    assert.equal(web.fileNumber(bad),undefined,bad);assert.ok(!api.fileNumber.test(bad) || Number(bad)>api.lastFile,bad)
  }
})
