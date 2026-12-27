import test from 'node:test'
import assert from 'node:assert/strict'
import {SharedDraft} from '../client/app/write/shared-draft.ts'
import {cleanTags as clean,topics} from '../client/app/tags.ts'
import {edit} from '../client/app/write/typing.ts'
import {hear,listenFrom,settle,write} from '../client/app/write/voice.ts'


// A browser in miniature. Each tab sees its own writes at once and other tabs' writes only when
// the message arrives, in order. That is how localStorage behaves across processes.
function browser({member='ann'}={}){
  let clock=1e6
  const disk=new Map(),tabs=[]
  const b={
    disk,tabs,now:()=>clock,wait:ms=>{clock+=ms},
    open(who=member){
      const tab={view:new Map(disk),inbox:[],own:new Map(),full:false,news:[]}
      const put=(k,v)=>{
        if(tab.full && v!==null)throw Error('QuotaExceededError')
        v===null?tab.view.delete(k):tab.view.set(k,v)
        v===null?disk.delete(k):disk.set(k,v)
        for(const t of tabs)if(t!==tab && t.live)t.inbox.push({k,v})
        // Messages sent before this write no longer change what this tab sees.
        tab.own.set(k,tab.inbox.filter(m=>m.k===k).length)
      }
      tab.shared=new SharedDraft(who,()=>({getItem:k=>tab.view.get(k)??null,setItem:put,removeItem:k=>put(k,null)}),clean,()=>clock)
      tab.key='longhand:v1:'+who;tab.live=true
      tab.hear=()=>{
        const m=tab.inbox.shift()
        if(!m)return false
        const newer=tab.own.get(m.k)??0
        if(newer)tab.own.set(m.k,newer-1)
        else m.v===null?tab.view.delete(m.k):tab.view.set(m.k,m.v)
        if(!tab.sending && (m.k===tab.key || m.k===tab.shared.done))tab.news.push(m.k===tab.key?tab.shared.receive(m.v):tab.shared.sync())
        return true
      }
      tab.type=text=>{clock+=5;tab.shared.touch();edit(tab.shared.draft,tab.shared.draft.body+text,'insertText')}
      tab.set=text=>{clock+=5;tab.shared.touch();edit(tab.shared.draft,text,'deleteContentBackward')}
      tab.tags=list=>{clock+=5;tab.shared.setTags(list)}
      tab.save=()=>tab.shared.save()
      tab.close=()=>{tab.live=false}
      tab.shared.sync();tabs.push(tab)
      return tab
    },
    settle(){for(let i=0;i<60;i++){b.rounds=Math.max(b.rounds??0,i);let busy=false;for(const t of tabs)while(t.live && t.hear())busy=true;for(const t of tabs)if(t.live && t.shared.dirty){t.save();busy=true}if(!busy)return}assert.fail('tabs never agree')},
    stored:(who=member)=>JSON.parse(disk.get('longhand:v1:'+who)??'null')
  }
  return b
}
const body=t=>t.shared.draft.body
const texts=d=>d?[d.body,...(d.others??[]).map(v=>v.body)]:[]
// Publishing as the writer does it: send what is on screen, then clear exactly that.
function publish(tab,server,{answer=true}={}){
  const sent=tab.shared.sending()
  if(tab.shared.dirty)tab.save()
  tab.sending=true
  return {arrive(){if(!server.has(sent.id))server.set(sent.id,sent)},
    finish(){tab.sending=false;if(answer){tab.shared.published(sent)}},sent}
}

test('words typed before the autosave survive when another tab starts and finishes publishing',()=>{
  for(const order of ['before','during','saved','after']){
    const b=browser(),a=b.open(),server=new Map()
    a.type('x'.repeat(90));a.save();const t=b.open()
    assert.equal(body(t),'x'.repeat(90))
    if(order==='before')t.type(' NEW')
    // The old writer stored its submission details here. Such a message must not replace anything.
    a.shared.mark();a.save();t.hear()
    const p=publish(a,server)
    if(order==='during')t.type(' NEW')
    if(order==='saved'){t.type(' NEW');t.save()}
    p.arrive();p.finish()
    if(order==='after'){t.type(' NEW')}
    while(t.hear());
    assert.match(body(t),/ NEW$/,order)
    t.save()
    assert.match(b.stored().body,/ NEW$/,order)
    assert.match(body(b.open()),/ NEW$/,order)
    assert.equal(server.size,1)
  }
})
test('an unchanged draft is cleared everywhere, and its typing history goes with it',()=>{
  const b=browser(),a=b.open(),server=new Map()
  a.type('story '.repeat(20));a.save()
  const t=b.open(),u=b.open(),p=publish(a,server)
  p.arrive();p.finish();while(t.hear());while(u.hear());
  assert.equal(b.stored(),null)
  assert.deepEqual([body(t),body(u),t.shared.draft.keystroke_log.length],['','',0])
  assert.ok(t.news.some(n=>n.cleared))
  // A blur or a closing tab does not bring it back.
  t.save();assert.equal(b.stored(),null)
  // The same words in a new draft are a new story.
  t.type('story '.repeat(20))
  assert.notEqual(t.shared.sending().id,p.sent.id)
})
test('an older message never replaces newer words or cancels their save',()=>{
  const b=browser(),a=b.open()
  a.type('one');a.save();const t=b.open()
  a.type(' two');a.save();const old=b.disk.get(a.key)
  t.hear();t.type(' three')
  t.shared.receive(old)
  assert.equal(body(t),'one two three');assert.equal(t.shared.dirty,true)
  t.save();t.shared.receive(old)
  assert.equal(b.stored().body,'one two three')
})
test('edits made at the same moment are both kept, and every tab agrees',()=>{
  for(const count of [2,3,4]){
    const b=browser(),first=b.open()
    first.type('Start.');first.save()
    const tabs=[first,...Array.from({length:count-1},()=>b.open())]
    tabs.forEach((t,i)=>t.type(' Tab'+i))
    tabs.forEach(t=>t.save())
    b.settle()
    const want=tabs.map((_,i)=>'Start. Tab'+i).sort()
    assert.deepEqual(texts(b.stored()).sort(),want)
    for(const t of tabs)assert.deepEqual(texts(t.shared.draft).sort(),want)
    assert.equal(new Set(tabs.map(body)).size,1)
    // The set-aside version carries its own typing history, and choosing it swaps them.
    const t=tabs[0],before=body(t),v=t.shared.draft.others[0]
    assert.ok(v.keystroke_log.length)
    t.shared.choose(0);t.save();b.settle()
    assert.equal(body(tabs[1]),v.body)
    assert.ok(texts(b.stored()).includes(before))
    while(t.shared.draft.others.length){t.shared.discard(0);t.save()}
    b.settle()
    for(const x of tabs)assert.deepEqual(texts(x.shared.draft),[v.body])
  }
})
test('publishing one version never moves aside the words being typed in another tab',()=>{
  const b=browser(),a=b.open(),t=b.open()
  a.type('First.');t.type('Second one.');a.save();t.save();b.settle()
  const main=body(a),aside=a.shared.draft.others[0].body
  t.type(' Typing');b.wait(500)
  const p=publish(a,new Map());p.finish();b.settle()
  assert.equal(body(t),main+' Typing')
  assert.deepEqual(texts(b.stored()),[main+' Typing',aside])
})
test('a version set aside with an older mix of tags opens with tags that fit',()=>{
  const b=browser(),a=b.open()
  a.type('Main.');a.save()
  const old=tags=>({did:'old'+tags,body:'Older words '+tags,tags,keystroke_log:[[90,'c']],used_voice:false,at:1})
  a.shared.draft.others=[old(['interviews','travel']),old(['funny'])];a.shared.mark();a.save()
  const t=b.open();t.shared.choose(0)
  assert.deepEqual(t.shared.draft.tags,['travel'])
  t.save();b.settle()
  while(b.stored()){const p=publish(t,new Map());p.finish();b.settle();assert.deepEqual(clean(t.shared.draft.tags),t.shared.draft.tags)}
})
test('tag changes from several tabs are combined one by one',()=>{
  const b=browser(),a=b.open()
  a.type('text');a.tags(['food']);a.save();const t=b.open(),u=b.open()
  a.tags(['food','cooking']);u.type(' more')
  a.save();u.save();b.settle()
  for(const x of [a,t,u])assert.deepEqual([body(x),x.shared.draft.tags,x.shared.draft.others??[]],['text more',['food','cooking'],[]])
  // Two topics do not fit. The newest choice stays, and the writer is told which one was left out.
  a.tags(['travel','culture']);t.tags(['health','habits']);a.save();t.save();b.settle()
  for(const x of [a,t,u])assert.deepEqual(x.shared.draft.tags,['health','habits'])
  assert.ok([...a.news,...t.news].some(n=>n.dropped?.includes('travel')))
  // Changing only tags while another tab publishes keeps the draft.
  const p=publish(a,new Map());t.tags(['money']);p.finish();b.settle()
  assert.deepEqual(b.stored().tags,['money'])
})
test('dictation, its pauses and undo history survive another tab publishing',()=>{
  const b=browser(),a=b.open()
  a.type('Typed first. ');a.save();const t=b.open(),ear=listenFrom()
  const p=publish(a,new Map())
  t.shared.touch();hear(ear,t.shared.draft,'then i spoke',b.now());write(ear,t.shared.draft,'then i spoke','en-IN');settle(ear,t.shared.draft,'en-IN')
  const log=structuredClone(t.shared.draft.voice_log),keys=t.shared.draft.keystroke_log.length
  p.finish();b.settle()
  assert.deepEqual([b.stored().used_voice,b.stored().voice_log,b.stored().keystroke_log.length],[true,log,keys])
  assert.match(body(t),/spoke\.$/)
})
test('a failed or repeated publish keeps its ID across retries, reloads and tabs',()=>{
  const b=browser(),a=b.open(),server=new Map()
  a.type('z'.repeat(100));a.tags(['food']);a.save()
  const one=publish(a,server,{answer:false});one.arrive();one.finish()
  // Refreshed while waiting: the draft is still there, and a second attempt is the same post.
  a.close();const again=b.open(),other=b.open()
  assert.equal(body(again),'z'.repeat(100))
  const two=publish(again,server),three=publish(other,server)
  two.arrive();three.arrive();two.finish();three.finish();b.settle()
  assert.equal(server.size,1);assert.equal(b.stored(),null)
  assert.match(two.sent.id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/)
})
test('when storage refuses, the tab keeps its words and retries',()=>{
  const b=browser(),a=b.open()
  a.type('base');a.save();const t=b.open()
  t.full=true;t.type(' only here');t.save()
  assert.deepEqual([t.shared.failed,t.shared.dirty],[true,true])
  const p=publish(a,new Map());p.finish();while(t.hear());
  assert.equal(body(t),'base only here')
  t.full=false;t.save()
  assert.equal(b.stored().body,'base only here');assert.equal(t.shared.failed,false)
  const broken=new SharedDraft('x',()=>{throw Error('blocked')},clean)
  broken.touch();edit(broken.draft,'hello','insertText');broken.save();broken.sync()
  assert.deepEqual([broken.draft.body,broken.failed],['hello',true])
})
test('accounts never see each other’s drafts',()=>{
  const b=browser(),ann=b.open('ann'),cat=b.open('cat')
  ann.type('ann writes');ann.save();cat.type('cat writes');cat.save();b.settle()
  const p=publish(ann,new Map());p.finish();b.settle()
  assert.deepEqual([b.stored('ann'),b.stored('cat').body,body(cat)],[null,'cat writes','cat writes'])
})
test('drafts saved by earlier versions open the same in every tab',()=>{
  const b=browser(),old={body:'from before',used_voice:false,keystroke_log:[[0,'c']],last:5,tag:'food'}
  b.disk.set('longhand:v1:ann',JSON.stringify(old))
  const a=b.open(),t=b.open()
  assert.deepEqual([body(a),a.shared.draft.tags],['from before',['food']])
  a.type('!');a.save();b.settle()
  assert.deepEqual(texts(t.shared.draft),['from before!'])
  // A page from before the update rewrites the text without counting.
  b.disk.set(a.key,JSON.stringify({...b.stored(),body:'from before! and after'}))
  const raw=b.disk.get(a.key);for(const x of [a,t]){x.view.set(a.key,raw);x.shared.receive(raw)}
  b.settle()
  assert.equal(body(a),'from before! and after')
  for(const bad of ['{','null','{"body":1}','[]']){b.disk.set(a.key,bad);assert.equal(body(b.open()),'')}
})

// Random orders of typing, saving, hearing, publishing, failing and reloading in two to four tabs.
// Every word must end up in a post or in the saved draft, and no text may be posted twice.
const runs=Number(process.env.MODEL_RUNS||400)
test('no word is lost and nothing is posted twice in '+runs+' random runs',()=>{
  let seed=Number(process.env.MODEL_SEED||20261227)
  const random=n=>{seed=Math.imul(seed^seed>>>15,2246822519)+0x6d2b79f5|0;return ((seed^seed>>>13)>>>0)%n}
  let posts=0,kept=0,conflicts=0,rounds=0
  for(let run=0;run<runs;run++){
    const b=browser(),server=new Map(),words=new Map()
    let n=0
    const tabs=Array.from({length:2+random(3)},()=>b.open()),flying=[]
    const steps=12+random(30)
    for(let i=0;i<steps;i++){
      b.wait(random(120))
      const at=random(tabs.length),t=tabs[at],busy=t.sending
      switch(random(10)){
        case 0:case 1:case 2:if(!busy){const w='<'+run+'.'+n+++'>';t.type(w);words.set(w,at)}break
        case 3:if(!busy)t.save();break
        case 9:if(!busy){const topic=Object.keys(topics)[random(4)],detail=topics[topic][random(3)-1];t.tags(random(5)?clean([topic,detail]):[])}break
        case 4:case 5:t.hear();break
        case 6:if(!busy && body(t).length){const p=publish(t,server,{answer:random(4)>0});if(random(5))p.arrive();else p.failed=true;flying.push([t,p])}break
        case 7:if(flying.length){const [f,p]=flying.splice(random(flying.length),1)[0];if(p.failed)f.sending=false;else p.finish()}break
        // Messages already on their way are heard before a person can close the tab.
        case 8:if(!busy && random(3)===0){while(t.hear());t.save();if(!t.shared.dirty){t.close();tabs[at]=b.open()}}
      }
    }
    for(const [f,p] of flying)if(p.failed)f.sending=false;else p.finish()
    b.settle();for(const t of tabs)t.news.push(t.shared.sync());b.settle()
    const saved=texts(b.stored()),published=[...server.values()].map(p=>p.body)
    for(const w of words.keys())assert.ok([...saved,...published].some(x=>x.includes(w)),'run '+run+' lost '+w)
    for(const t of tabs)assert.deepEqual(texts(t.shared.draft).filter(Boolean),saved.filter(Boolean),'run '+run+' tabs differ')
    for(const t of tabs)assert.deepEqual(t.shared.draft.tags??[],b.stored()?.tags??[],'run '+run+' tags differ')
    assert.deepEqual(clean(b.stored()?.tags),b.stored()?.tags??[],'run '+run+' tags do not fit')
    assert.equal(new Set([...server.values()].map(p=>p.body+p.tags)).size,published.length,'run '+run+' posted twice')
    rounds=Math.max(rounds,b.rounds);posts+=published.length;kept+=saved.filter(Boolean).length?1:0;conflicts+=saved.length>1?1:0
  }
  // Tabs agree after a few messages instead of writing over each other forever.
  assert.ok(rounds<12,'rounds '+rounds)
  assert.ok(posts>runs/3 && kept>runs/6 && conflicts>runs/30,[posts,kept,conflicts].join())
})
