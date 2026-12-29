import test from 'node:test'
import assert from 'node:assert/strict'
import {SharedDraft,chosen} from '../client/app/write/shared-draft.ts'
import {cleanTags} from '../client/app/tags.ts'
import {edit} from '../client/app/write/typing.ts'
import {RemoteDraft} from '../client/app/write/remote-draft.ts'
import {model,never} from './anonymity-model.mjs'

/** A tab with storage of its own. Drafts are handed over by hand, so every order can be tried. */
function tab(skew=0){
  const disk=new Map(),t={disk}
  t.shared=new SharedDraft('ann',()=>({getItem:k=>disk.get(k)??null,setItem:(k,v)=>disk.set(k,v),removeItem:k=>disk.delete(k)}),cleanTags,()=>clock+skew)
  t.type=w=>{clock+=5;t.shared.touch();edit(t.shared.draft,t.shared.draft.body+w,'insertText');t.shared.save()}
  t.box=on=>{clock+=5;t.shared.pick('anonymous',on?'yes':null);t.shared.save()}
  return t
}
let clock=1e9
const body=t=>t.shared.draft.body,hidden=t=>chosen(t.shared.draft,'anonymous')==='yes'
const copy=t=>JSON.stringify(t.shared.draft),give=(from,to)=>to.shared.receive(copy(from))
/** Everyone hears everyone, in the given order, until nothing changes. */
function meet(tabs){for(let i=0;i<4;i++)for(const a of tabs)for(const b of tabs)if(a!==b)give(a,b)}
const orders=([first,...rest])=>rest.length?orders(rest).flatMap(o=>[...o.keys(),o.length].map(i=>[...o.slice(0,i),first,...o.slice(i)])):[[first]]
const start=(n,text,skews=[])=>{const tabs=Array.from({length:n},(_,i)=>tab(skews[i]??0));tabs[0].type(text);for(const t of tabs.slice(1))give(tabs[0],t);return tabs}
const hour=3600000

test('taking a tick back undoes only the ticks its writer had seen, in every order and with any clock',()=>{
  for(const skews of [[0,0],[hour,0],[0,hour],[-hour,hour]])for(const swap of [false,true]){
    const [a,b]=start(2,'The same words in both.',skews)
    a.box(true);b.box(true);b.box(false)
    meet(swap?[b,a]:[a,b])
    assert.deepEqual([hidden(a),hidden(b)],[true,true],'nobody undid the tick made in the first tab')
    // Now both ticks were seen, so one untick is enough, and it lasts.
    a.box(false);meet([a,b]);assert.deepEqual([hidden(a),hidden(b)],[false,false])
    b.type(' And more.');meet([b,a]);assert.deepEqual([hidden(a),hidden(b),body(a)],[false,false,'The same words in both. And more.'])
  }
})
test('three writers at once: a tick that nobody undid survives a tick and untick made next to it',()=>{
  for(const skews of [[0,0,0],[hour,0,-hour],[-hour,hour,0]])for(const order of orders([0,1,2])){
    const [a,b,c]=start(3,'We met at the old bridge.',skews)
    c.box(true)
    a.type(' It rained.');a.box(true);a.box(false)
    b.type(' It was dark.')
    meet(order.map(i=>[a,b,c][i]))
    for(const t of [a,b,c])assert.equal(hidden(t),true,'order '+order+' clocks '+skews+' shows "'+body(t)+'" with a name')
    assert.equal(new Set([a,b,c].map(t=>JSON.stringify([body(t),t.shared.texts(t.shared.draft)]))).size,1)
    // Every version stays anonymous until the name is put on that very version.
    a.box(false);meet([a,b,c]);assert.deepEqual([a,b,c].map(hidden),[false,false,false])
    assert.ok(a.shared.draft.others.length);assert.ok(a.shared.draft.others.every(v=>v.anonymous==='yes'))
    a.shared.choose(0);a.shared.save();meet([a,b,c]);assert.deepEqual([a,b,c].map(hidden),[true,true,true])
  }
})
test('hearing old copies late, twice or in any order never puts a name on a text',()=>{
  const [a,b]=start(2,'One start.'),past=[copy(a)]
  b.box(true);past.push(copy(b));b.type(' Then more.');past.push(copy(b));give(b,a);a.type(' And an end.');past.push(copy(a))
  for(const order of orders(past))for(const t of [a,b]){for(const raw of [...order,...order])t.shared.receive(raw);assert.equal(hidden(t),true)}
  a.box(false);meet([a,b])
  // The same copies again: they hold the tick, which was undone since.
  for(const raw of past)for(const t of [a,b])t.shared.receive(raw)
  assert.deepEqual([hidden(a),hidden(b),body(a)],[false,false,'One start. Then more. And an end.'])
})
test('two branches of one story share a tick made before they parted, also if one of them undid it',()=>{
  const [a,b]=start(2,'How it began.')
  a.box(true);a.type(' My side.');a.box(false);b.type(' The other side.')
  meet([a,b]);const texts=[a.shared.draft,...a.shared.draft.others]
  assert.equal(texts.length,2)
  for(const d of texts)assert.equal(chosen(d,'anonymous'),d.body.includes('My side')?null:'yes',d.body)
})
test('a tick made just now in another tab is seen before a name is published',()=>{
  const [a,b]=start(2,'Nothing heard yet.');a.box(true)
  assert.equal(b.shared.hiddenElsewhere(),false)
  b.disk.set(b.shared.key,copy(a));assert.deepEqual([hidden(b),b.shared.hiddenElsewhere()],[false,true])
  b.shared.sync();assert.equal(hidden(b),true)
  b.box(false);assert.equal(b.shared.hiddenElsewhere(),false)
  // Also if that tab threw its draft away since.
  const [c,d]=start(2,'Gone again.');c.box(true);c.shared.discardAll();for(const [k,v] of c.disk)d.disk.set(k,v);d.disk.delete(d.shared.key)
  assert.deepEqual([hidden(d),d.shared.hiddenElsewhere(),hidden(d)],[false,true,true])
})
test('a tick outlives the text it was made on',()=>{
  // One tab published the first words with a name. This one had just ticked the box on them.
  const [a,b]=start(2,'The first words.'),sent=b.shared.sending()
  b.type(' And newer ones.');a.box(true)
  const end={...sent,at:clock};a.shared.fromServer(null,[end]);assert.equal(body(a),'')
  give(b,a);assert.deepEqual([body(a),hidden(a)],['The first words. And newer ones.',true])
  meet([a,b]);assert.equal(hidden(b),true)
})
test('a version set aside hears that its story was published anonymously',()=>{
  const [a,b]=start(2,'How it began.')
  b.box(true);const sent=b.shared.sending();b.shared.published(sent)
  a.type(' My side of it.');const other=tab();other.type('Another story, longer than that one.');give(other,a)
  const aside=a.shared.draft.others.find(v=>v.body.startsWith('How'))??a.shared.draft;assert.notEqual(chosen(aside,'anonymous'),'yes')
  a.shared.fromServer(null,[{...sent,at:clock}])
  for(const v of [a.shared.draft,...a.shared.draft.others])if(v.body.startsWith('How'))assert.equal(chosen(v,'anonymous'),'yes')
})
test('throwing a draft away keeps versions it never held, and tells the ticks of every story in it',()=>{
  const [a,b]=start(2,'The same beginning.'),c=tab();c.type('Something else entirely.');give(c,b)
  a.shared.discardAll();const [end]=a.shared.pending();assert.equal(end.all,true)
  b.shared.fromServer(null,[end]);assert.deepEqual([body(b),b.shared.draft.others],['Something else entirely.',[]])
  const d=tab(),e=tab();d.type('One story.');e.type('A second story.');e.box(true);give(e,d)
  const dids=[d.shared.draft,...d.shared.draft.others].map(v=>v.did);d.shared.discardAll()
  assert.deepEqual(d.shared.pending().map(p=>p.did).sort(),[...dids].sort())
  for(const p of d.shared.pending())assert.equal(Object.keys(p.ticks).length,1)
})
test('the server hears of every tick, and of drafts thrown away, before anything else is saved',async()=>{
  const a=tab(),sent=[],answers=[],ask=(path,method='GET',data)=>new Promise(ok=>{sent.push([method+' '+path.split('?')[0],JSON.parse(JSON.stringify(data??null))]);answers.push(ok)})
  const remote=new RemoteDraft(a.shared,ask,()=>{},()=>{},2e9),pause=()=>new Promise(r=>setImmediate(r)),answer=async x=>{answers.shift()(x);await pause()}
  // The draft is ticked and thrown away while the page is still loading. A new one is started.
  a.type('Never saved anywhere.');void remote.sync();await pause();assert.equal(sent.at(-1)[0],'GET /me/draft')
  a.box(true);const did=a.shared.draft.did;a.shared.discardAll();a.type('Something new.')
  await answer({revision:0,draft:null,ended:[]});await answer();await answer()
  assert.deepEqual(sent.map(s=>s[0]),['GET /me/draft','POST /me/draft/ticks','POST /me/draft/discard','PUT /me/draft'])
  assert.equal(Object.keys(sent[1][1].stories[did]).length,1);assert.equal(sent[2][1].did,did)
  await answer({revision:1});remote.refresh();await pause();assert.equal(sent.at(-1)[0],'GET /me/draft','told once');remote.close()
})
test('clicking the box does not bring a published text back',()=>{
  const [a,b]=start(2,'The first half.',[hour,0]);b.type(' And the rest.');const sent=b.shared.sending();b.shared.published(sent)
  a.box(true);a.box(false);a.shared.fromServer(null,[{...sent,at:clock}])
  assert.equal(body(a),'');assert.equal(a.disk.has(a.shared.key),false)
})
test('a box ticked before anything is typed is saved, and two such drafts become one',()=>{
  const a=tab(),b=tab();a.box(true);b.box(true);b.box(false)
  assert.deepEqual(a.shared.draft.clock,{})
  meet([a,b]);assert.equal(a.shared.draft.did,b.shared.draft.did);assert.deepEqual([hidden(a),hidden(b)],[true,true])
  b.type('Then the story.');meet([b,a]);assert.deepEqual([hidden(a),body(a)],[true,'Then the story.'])
})
test('a box ticked before anything is typed stays ticked, whatever ended before',()=>{
  for(const key of ['anonymous','sharing']){
    const a=tab(),on=()=>chosen(a.shared.draft,key)==='yes'
    // A story from this browser and one from another device are published first.
    a.type('An earlier story.');const sent=a.shared.sending();a.shared.published(sent)
    clock+=5;a.shared.pick(key,'yes');a.shared.save();const {did,ticks,picked}=a.shared.draft
    const told={id:'ticks',did,clock:{},tagged:{},picked:{},ticks,at:0},other={...sent,id:'other',did:'elsewhere',clock:{z:9},at:clock+hour}
    a.shared.fromServer(null,[told]);a.shared.fromServer({...a.shared.draft},[{...sent,at:1},other,told]);a.shared.sync()
    assert.ok(on(),key+' is still chosen');assert.equal(a.shared.draft.did,did)
    a.type('Then the story.');a.shared.fromServer(null,[told,other]);assert.ok(on());assert.equal(body(a),'Then the story.')
    // Throwing exactly this draft away still ends it.
    const b=tab();b.shared.fromServer({body:'',used_voice:false,keystroke_log:[],last:0,tags:[],did,ticks,picked,clock:{},at:1},[{...told,id:'x',picked,all:true}]);assert.equal(b.shared.draft.did,undefined)
  }
})
test('a late message with a draft that has ended does not untick the box on a new page',()=>{
  const [a,b]=start(2,'Thrown away here.'),late=copy(a);b.box(true);give(b,a);const later=copy(b)
  a.shared.discardAll();a.box(true);const {did}=a.shared.draft
  for(const old of [late,later]){a.shared.receive(old);assert.deepEqual([hidden(a),body(a),a.shared.draft.did],[true,'',did])}
  a.disk.set(a.shared.key,later);a.shared.sync();a.shared.save()
  assert.deepEqual([hidden(a),body(a),JSON.parse(a.disk.get(a.shared.key)).did],[true,'',did])
  a.type('The new story.');assert.deepEqual([hidden(a),body(a)],[true,'The new story.'])
})
test('a tick on an empty page outlives a draft that joined it, unless whoever ended that draft knew of it',()=>{
  for(const heard of [false,true])for(const way of ['discarded','published','far away']){
    // The tick may have come from a third tab, and one untick settles it for both.
    const a=tab(),b=tab(),c=tab();c.box(true);give(c,a)
    b.type('Written in the other tab.');if(heard)give(a,b)
    give(b,a);assert.deepEqual([hidden(a),body(a)],[true,'Written in the other tab.'])
    if(!heard)b.type(' And more.')
    const sent=b.shared.sending(),end={...sent,at:clock,all:way==='discarded'}
    if(way==='far away')a.shared.fromServer(null,[end])
    else{a.disk.set(a.shared.done,JSON.stringify(end));a.disk.delete(a.shared.key);a.shared.sync()}
    assert.deepEqual([body(a),hidden(a)],['',!heard],way+(heard?', heard':', not heard'))
    if(!heard)assert.ok(a.disk.has(a.shared.key),'and it is saved')
    // Unticking it here is final, and so is typing: the tick then belongs to those words.
    a.box(false);a.shared.sync();assert.equal(hidden(a),false)
    if(!heard){meet([a,c]);assert.deepEqual([hidden(a),hidden(c)],[false,false])}
  }
})
test('tabs that agree stop writing, also when old copies keep arriving',()=>{
  const [a,b]=start(2,'Agreed.'),old=copy(a);b.type(' More.');b.box(true);give(b,a);a.shared.save()
  let writes=0
  const set=a.disk.set.bind(a.disk);a.disk.set=(k,v)=>{writes++;return set(k,v)}
  for(let i=0;i<20;i++){a.shared.receive(old);a.shared.receive(copy(b));a.shared.sync();a.shared.save()}
  assert.ok(writes<=1,'wrote '+writes+' times');assert.deepEqual([body(a),hidden(a)],['Agreed. More.',true])
  // Two empty pages with the same tick, after a draft was thrown away.
  const [c,d]=[tab(),tab()];c.type('Gone.');give(c,d);c.shared.discardAll();d.disk.set(d.shared.done,c.disk.get(c.shared.done));d.shared.sync()
  c.box(true);give(c,d);give(d,c);writes=0
  for(const t of [c,d]){const set=t.disk.set.bind(t.disk);t.disk.set=(k,v)=>{writes++;return set(k,v)}}
  for(let i=0;i<20;i++){give(c,d);give(d,c)}
  assert.ok(writes<=2,'wrote '+writes+' times');assert.deepEqual([hidden(c),hidden(d)],[true,true])
})
test('publishing one version keeps the other, also in tabs and on devices that show it',()=>{
  for(const way of ['notice','storage','server','own'])for(const named of [false,true]){
    const [a,b]=[tab(),tab()];a.type('The first story.');b.type('Another one.');meet([a,b])
    // One page goes on with the first, the other still shows the second.
    const other=copy(b).includes('"body":"Another one."')?b:a,one=other===a?b:a
    if(body(one)!=='The first story.')one.shared.choose(one.shared.draft.others.findIndex(v=>v.body==='The first story.'))
    const still=JSON.parse(copy(other));if(named)one.box(true),one.box(false)
    one.type(' It goes on.');const sent=one.shared.sending(),end={...sent,at:clock}
    // It had heard of everything except the last words.
    other.shared.draft={...still};other.disk.set(other.shared.key,JSON.stringify(still))
    if(way==='notice')other.shared.fromServer(null,[end])
    if(way==='storage'){other.shared.draft=still;other.disk.delete(other.shared.key);other.disk.set(other.shared.done,JSON.stringify(end));other.shared.sync()}
    if(way==='server'){const c=tab();c.shared.fromServer(still,[end]);assert.match(copy(c),/Another one\./,way);continue}
    if(way==='own'){one.disk.set(one.shared.key,JSON.stringify(still));one.shared.published(sent);assert.match(copy(one),/Another one\./,way);assert.notEqual(body(one),'The first story. It goes on.');continue}
    assert.match(copy(other),/Another one\./,way)
    one.shared.published(sent);meet([one,other]);assert.match(copy(one),/Another one\./);assert.equal(body(one),body(other))
    // An older state of what was published still ends.
    const old=tab();old.shared.fromServer(null,[]);old.shared.draft={...still,body:'The first',others:[]};old.shared.save();old.shared.fromServer(null,[end]);assert.equal(body(old),'')
  }
})
test('ticks written over by another tab are put back',()=>{
  const [a,b]=start(2,'The same start.');b.box(true)
  const list=b.disk.get(b.shared.ticks),before=JSON.parse(list);before.elsewhere={x:1}
  // Both write their list at the same moment, and the first one wins. Its message comes later.
  a.box(true);a.box(false);assert.equal(hidden(a),false)
  a.shared.learn(JSON.stringify(before));assert.equal(hidden(a),true)
  const now=JSON.parse(a.disk.get(a.shared.ticks));assert.equal(Object.keys(now[a.shared.draft.did]).length,2);assert.deepEqual(now.elsewhere,{x:1})
  a.box(false);a.shared.learn(list);assert.equal(hidden(a),false,'the same news twice changes nothing')
  for(const odd of [null,'','{','[]','{"d":5}'])a.shared.learn(odd)
  assert.equal(hidden(a),false)
  // While dictating or publishing, nothing is stored yet, but the box already shows it.
  const c=tab();c.shared.receive(copy(a));const was=c.disk.get(c.shared.key),[id]=c.shared.held()
  c.shared.learn(JSON.stringify({[id]:{later:1}}),true)
  assert.deepEqual([hidden(c),c.shared.dirty,c.disk.get(c.shared.key)],[true,true,was])
})
test('drafts stored before ticks were counted keep their choice',()=>{
  const words={body:'An older draft.',keystroke_log:[],used_voice:false,last:1,did:'d1',clock:{t:1},at:5,tags:[]}
  for(const [picked,others,want,aside] of [[{anonymous:['yes',7]},[],true],[{anonymous:[null,9,7]},[],false],[{anonymous:[null,9]},[],false],[{},[],false],
    [{anonymous:[null,9,7]},[{body:'Set aside.',keystroke_log:[],used_voice:false,tags:[],anonymous:'yes'}],false,'yes']]){
    const a=tab(),b=tab();for(const t of [a,b]){t.disk.set(t.shared.key,JSON.stringify({...words,picked,others}));t.shared.sync()}
    meet([a,b]);assert.deepEqual([hidden(a),hidden(b)],[want,want],JSON.stringify(picked))
    if(aside)assert.equal(a.shared.draft.others[0].anonymous,aside)
    a.box(!want);meet([a,b]);assert.deepEqual([hidden(a),hidden(b)],[!want,!want])
  }
  // A page that does not count ticks changed the choice.
  const c=tab();c.type('Mixed.');c.box(true);c.box(false);const d=JSON.parse(copy(c));d.picked.anonymous=['yes',clock+9];c.shared.receive(JSON.stringify(d));assert.equal(hidden(c),true)
})
test('random tabs and devices: what was ticked stays anonymous, and nothing is lost, doubled or left behind',async()=>{
  const {found,first}=await model(Number(process.env.MODEL_RUNS||400),Number(process.env.MODEL_SEED||38))
  for(const kind of never)assert.equal(found[kind],0,kind+' '+JSON.stringify(first[kind]))
  assert.ok(found.ticks>found.runs && found.unticks>found.runs && found.merges>found.runs/2 && found.anonymous>found.runs/20 && found.refused>0,JSON.stringify(found))
})
