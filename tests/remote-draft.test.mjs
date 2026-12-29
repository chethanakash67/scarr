import test from 'node:test'
import assert from 'node:assert/strict'
import {SharedDraft,chosen} from '../client/app/write/shared-draft.ts'
import {RemoteDraft} from '../client/app/write/remote-draft.ts'
import {cleanTags as clean} from '../client/app/tags.ts'
import {edit} from '../client/app/write/typing.ts'
import {prompts,shuffled} from '../client/app/write/prompts.ts'

let clock=1e6
/** The server in miniature: one row, refused when the save started from an older version. */
function server(){
  const s={revision:0,draft:null,ended:[],down:false,saves:0,told:0,lose:false,
    async send(path,method='GET',data){
      await null
      if(s.down)throw Object.assign(Error('offline'),{status:503})
      // Only the newest are sent to everyone. Older ones are for a page that still holds that draft.
      const state=(dids=[])=>structuredClone({revision:s.revision,draft:s.draft,ended:s.ended.filter((e,i)=>i>=s.ended.length-20 || dids.includes(e.did))})
      const covered=(end,d)=>Object.entries(d.clock).every(([k,n])=>(end.clock[k]??0)>=n) && ['sharing','anonymous','type','related'].every(k=>(end.picked?.[k]?.[1]??-1)>=(d.picked?.[k]?.[1]??-1))
      if(path==='/me/draft/discard'){
        s.told++
        if(!s.ended.some(e=>e.id===data.id && e.at===data.at))s.ended.push(structuredClone(data))
        if(s.draft && covered(data,s.draft))s.draft=null
        s.revision++
        if(s.lose){s.lose=false;throw Object.assign(Error('answer lost'),{status:undefined})}
        return
      }
      if(method==='GET')return state(new URLSearchParams(path.split('?')[1]).getAll('did'))
      if(data.base!==s.revision)throw Object.assign(Error('changed'),{status:409,code:'draft_changed',latest:state()})
      s.draft=structuredClone(data.draft);s.revision++;s.saves++
      return {revision:s.revision}
    }}
  return s
}
/** One device: its own storage, one tab. */
function device(srv,who='ann'){
  const disk=new Map(),d={states:[],disk,full:false}
  d.open=()=>{
    d.shared=new SharedDraft(who,()=>({getItem:k=>disk.get(k)??null,setItem:(k,v)=>{if(d.full)throw Error('full');disk.set(k,v)},removeItem:k=>disk.delete(k)}),clean,()=>++clock)
    d.shared.sync()
    d.remote=new RemoteDraft(d.shared,srv.send,()=>{},s=>d.states.push(s),5)
    return d.remote.sync()
  }
  d.type=(text,later=false)=>{d.shared.touch();edit(d.shared.draft,d.shared.draft.body+text,'insertText');if(!later)d.shared.save()}
  /** Publishes what this device shows, with an answer that arrives at once. */
  d.publish=()=>{
    d.shared.save()
    const sent=d.shared.sending()
    srv.ended.push(structuredClone({...sent,at:++clock}));srv.revision++
    if(srv.draft?.clock && Object.entries(srv.draft.clock).every(([k,n])=>(sent.clock[k]??0)>=n) && !srv.draft.others?.length)srv.draft=null
    d.shared.published(sent)
    return sent.body
  }
  return d
}
const all=d=>[d.shared.draft.body,...(d.shared.draft.others??[]).map(v=>v.body)]

test('a draft follows its writer to another device, choices included',async()=>{
  const srv=server(),a=device(srv),b=device(srv)
  await a.open();a.type('The bus never came.');a.shared.setTags(['travel']);a.shared.pick('type','memory');a.shared.pick('related','11111111-1111-4111-8111-111111111111')
  await a.remote.sync()
  assert.equal(a.states.at(-1),'saved')
  await b.open()
  assert.equal(b.shared.draft.body,'The bus never came.')
  assert.deepEqual(b.shared.draft.tags,['travel'])
  assert.equal(chosen(b.shared.draft,'type'),'memory')
  assert.equal(chosen(b.shared.draft,'related'),'11111111-1111-4111-8111-111111111111')
  // Clearing a choice is a change too, and it is not undone by the older copy.
  b.shared.pick('type',null);b.shared.save();await b.remote.sync();await a.remote.sync();a.type(' So I walked.');await a.remote.sync()
  assert.equal(chosen(a.shared.draft,'type'),null)
})
test('coming back to a page shows what another device wrote, without a second version',async()=>{
  const srv=server(),a=device(srv),b=device(srv)
  await a.open();a.type('One');await a.remote.sync()
  await b.open();b.type(' two');await b.remote.sync()
  a.remote.refresh();await new Promise(r=>setTimeout(r,20))
  a.type(' three');await a.remote.sync()
  assert.deepEqual(all(a),['One two three'])
  assert.equal(srv.draft.body,'One two three')
  // Coming back offline changes nothing here.
  srv.down=true;a.remote.refresh();await new Promise(r=>setTimeout(r,20))
  assert.deepEqual(all(a),['One two three'])
})
test('words typed right after a save online are not taken for published ones',async()=>{
  for(const full of [false,true]){
    const srv=server(),a=device(srv),b=device(srv)
    await a.open();a.type('One');await a.remote.sync();await b.open()
    // Typed, but not in this browser's storage yet, or storage refuses it.
    b.full=full;b.type(' two',!full);await b.remote.sync()
    b.type(' three',!full)
    a.remote.refresh();await new Promise(r=>setTimeout(r,20))
    a.publish()
    await b.remote.sync()
    assert.equal(b.shared.draft.body,'One two three')
  }
})
test('deleted words and the page’s questions are never sent',async()=>{
  const srv=server(),a=device(srv)
  await a.open();a.type('Keep this. Secret thing')
  a.shared.touch();edit(a.shared.draft,'Keep this.','deleteContentBackward');a.shared.save();await a.remote.sync()
  const sent=JSON.stringify(srv.draft)
  assert.ok(!sent.includes('Secret'),sent)
  assert.ok(prompts.every(q=>!sent.includes(q)))
})
test('two devices writing at once both keep their words',async()=>{
  const srv=server(),a=device(srv),b=device(srv)
  await a.open();a.type('Shared start.');await a.remote.sync();await b.open()
  a.type(' From the laptop.');b.type(' From the phone.')
  await Promise.all([a.remote.sync(),b.remote.sync()])
  await a.remote.sync();await b.remote.sync();a.shared.touch();a.shared.draft.at=clock;a.shared.save();await a.remote.sync()
  const texts=[srv.draft.body,...srv.draft.others.map(v=>v.body)].join('|')
  assert.match(texts,/laptop/);assert.match(texts,/phone/)
})
test('a failed save says so, keeps the words and works again on retry',async()=>{
  const srv=server(),a=device(srv)
  await a.open();srv.down=true;a.type('Do not lose me.');await a.remote.sync()
  assert.equal(a.states.at(-1),'failed');assert.equal(a.shared.draft.body,'Do not lose me.')
  srv.down=false;await a.remote.sync()
  assert.equal(a.states.at(-1),'saved');assert.equal(srv.draft.body,'Do not lose me.')
})
test('a published draft does not return from a device that was offline, but newer words do',async()=>{
  for(const newer of [false,true]){
    const srv=server(),a=device(srv),b=device(srv)
    await a.open();a.type('The finished story.');await a.remote.sync();await b.open()
    srv.down=true;if(newer)b.type(' And one more thing.')
    srv.down=false
    // Published on the first device, the way POST /posts ends a draft.
    const sent=a.shared.sending();a.remote.hold()
    srv.ended.push({id:sent.id,did:sent.did,clock:sent.clock,tagged:sent.tagged,picked:sent.picked,at:clock});srv.draft=null;srv.revision++
    a.shared.published(sent);a.remote.close()
    b.type(newer?'!':'');await b.remote.sync()
    assert.equal(b.shared.draft.body,newer?'The finished story. And one more thing.!':'')
    if(!newer)assert.equal(srv.draft,null)
  }
})
test('discarding removes the draft and versions set aside, on every device',async()=>{
  const srv=server(),a=device(srv),b=device(srv)
  await a.open();a.type('Never mind this.');await a.remote.sync();await b.open();b.remote.close()
  await a.remote.discard()
  assert.equal(srv.draft,null);assert.deepEqual(all(a),[''])
  await b.open()
  assert.equal(b.shared.draft.body,'');assert.equal(srv.draft,null)
  a.type('A new one.');await a.remote.sync();assert.equal(srv.draft.body,'A new one.')
})
test('nothing is saved while publishing or after the page closed',async()=>{
  const srv=server(),a=device(srv)
  await a.open();a.type('one');await a.remote.sync();const n=srv.saves
  a.remote.hold();a.type(' two');await a.remote.sync();assert.equal(srv.saves,n)
  a.remote.release();await new Promise(r=>setTimeout(r,30));assert.equal(srv.saves,n+1)
  a.remote.close();a.type(' three');await a.remote.sync();assert.equal(srv.saves,n+1)
})
const runs=Number(process.env.MODEL_RUNS)||400
test('no word is lost across devices in '+runs+' random runs',async()=>{
  let seed=Number(process.env.MODEL_SEED)||7
  const random=n=>{seed=(seed*1103515245+12345)%2147483648;return Math.floor(seed/65536)%n}
  for(let run=0;run<runs;run++){
    const srv=server(),ds=[device(srv),device(srv),device(srv)],wrote=[],out=[]
    for(const d of ds)await d.open()
    for(let i=0;i<14;i++){
      const d=ds[random(3)]
      if(random(5)){const w='w'+run+'x'+i+'q ';d.type(w,!random(3));wrote.push(w)}
      if(!random(9))d.full=!d.full
      if(!random(7) && !srv.down && d.shared.draft.body)out.push(d.publish())
      if(!random(4))srv.down=!srv.down
      if(!random(3)){ds[random(3)].remote.refresh();await null}
      if(random(2))await Promise.all([d.remote.sync(),ds[random(3)].remote.sync()])
    }
    srv.down=false;for(const d of ds)d.full=false
    await new Promise(r=>setImmediate(r))
    for(let i=0;i<4;i++)for(const d of ds){await d.remote.sync();if(d.shared.dirty)d.shared.save()}
    const kept=[...out,srv.draft,...ds.map(d=>d.shared.draft)].flatMap(d=>!d?[]:typeof d==='string'?[d]:[d.body,...(d.others??[]).map(v=>v.body)]).join('|')
    for(const w of wrote)assert.ok(kept.includes(w),'run '+run+' lost '+w)
  }
})
test('all questions are shown before one repeats, and never the same one twice in a row',()=>{
  assert.equal(prompts.length,10);assert.equal(new Set(prompts).size,10)
  let last
  for(let i=0;i<200;i++){const round=shuffled(last);assert.deepEqual([...round].sort(),[...prompts].sort());assert.notEqual(round[0],last);last=round.at(-1)}
})

test('a draft discarded offline is discarded everywhere once the server hears of it',async()=>{
  for(const how of ['retry','reload','answer lost','storage refused']){
    const srv=server(),a=device(srv),b=device(srv)
    await a.open();a.type('I do not want this any more.');await a.remote.sync();await b.open()
    if(how==='answer lost')srv.lose=true;else srv.down=true
    a.full=how==='storage refused'
    await a.remote.discard()
    assert.deepEqual(all(a),['']);assert.equal(a.states.at(-1),'undone',how)
    if(srv.down){await a.remote.sync();assert.equal(a.states.at(-1),'undone')}
    srv.down=false
    if(how==='reload'){a.remote.close();await a.open()}else await a.remote.sync()
    assert.equal(a.states.at(-1),'idle',how);assert.equal(srv.draft,null,how)
    // Heard once more at most, and then never again.
    const told=srv.told;await a.remote.sync();await a.open();assert.equal(srv.told,told)
    b.remote.refresh();await new Promise(r=>setTimeout(r,20));await b.remote.sync();await b.open()
    assert.deepEqual([all(b),srv.draft],[[''],null],how)
  }
})
test('words written elsewhere after an offline discard are kept, and so is a new draft here',async()=>{
  const srv=server(),a=device(srv),b=device(srv)
  await a.open();a.type('Shared start.');await a.remote.sync();await b.open()
  srv.down=true;await a.remote.discard();a.type('Something new.');await a.remote.sync();assert.equal(a.states.at(-1),'failed')
  srv.down=false;b.type(' And more from the phone.');await b.remote.sync()
  await a.remote.sync();b.remote.refresh();await new Promise(r=>setTimeout(r,20))
  for(const d of [a,b])assert.deepEqual(all(d).sort(),['Shared start. And more from the phone.','Something new.'])
})
test('a device that was offline for many discards does not bring an old draft back',async()=>{
  for(const later of [19,20,21,60]){
    const srv=server(),a=device(srv),b=device(srv),c=device(srv)
    await a.open();a.type('Old and unwanted.');await a.remote.sync();await b.open();await c.open()
    b.remote.close();c.type(' But I went on here.');c.shared.save();c.remote.close()
    await a.remote.discard()
    // Each from a page opened afresh, so none of them says anything about the first one.
    for(let i=0;i<later;i++){await a.open();a.type('try '+i);await a.remote.sync();await a.remote.discard()}
    await b.open();assert.deepEqual([all(b),srv.draft],[[''],null],later+' later')
    // What was added there meanwhile was never discarded.
    await c.open();assert.deepEqual(all(c),['Old and unwanted. But I went on here.'])
  }
})
test('words added elsewhere to a story published without a name stay without one',async()=>{
  for(const [hidden,before,want] of [[true,false,'yes'],[true,true,'yes'],[false,false,null]]){
    const srv=server(),a=device(srv),b=device(srv)
    await a.open();a.type('Nobody knows this about me.');await a.remote.sync();await b.open()
    // b goes on without hearing of the tick, or takes it back before the story is out.
    if(before){a.shared.pick('anonymous','yes');a.shared.save();await a.remote.sync();b.remote.refresh();await new Promise(r=>setTimeout(r,20));b.shared.pick('anonymous',null);b.shared.save()}
    b.type(' And there is more.')
    if(hidden && !before){a.shared.pick('anonymous','yes');a.shared.save()}
    a.publish();b.remote.refresh();await new Promise(r=>setTimeout(r,20));await b.remote.sync()
    assert.equal(b.shared.draft.body,'Nobody knows this about me. And there is more.')
    assert.equal(chosen(b.shared.draft,'anonymous'),want)
    if(!want)continue
    // After that, the choice is the writer's again.
    b.shared.pick('anonymous',null);b.shared.save();await b.remote.sync();b.remote.refresh();await new Promise(r=>setTimeout(r,20));await b.remote.sync();await a.open()
    assert.deepEqual([chosen(b.shared.draft,'anonymous'),chosen(a.shared.draft,'anonymous')],[null,null])
  }
})
