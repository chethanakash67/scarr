import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {admin,setup} from './support.mjs'

// What happens when someone sends the same thing again because the first answer never arrived.
const typed=n=>Array.from({length:n},(_,i)=>[i%7?140:600,'c'])
const body='The night before my exam I locked myself out and studied under a street lamp until four in the morning.'
const story={body,keystroke_log:typed(body.length)}
const api='http://127.0.0.1:'+(process.env.PORT||4000)
const send=async(who,path,payload,method='POST')=>{
  const r=await fetch(api+path,{method,headers:{cookie:who.cookie,'content-type':'application/json','x-scarr-visitor':'10.9.'+[...crypto.getRandomValues(new Uint8Array(2))].join('.')},body:JSON.stringify(payload)})
  return {status:r.status,...(r.status===204?{}:await r.json())}
}
const live=(pool,who)=>pool.query('SELECT id,tags,share_at,share_ended_at FROM posts WHERE user_id=$1 AND deleted_at IS NULL ORDER BY created_at',[who.id]).then(r=>r.rows)
const boss=async(pool,add)=>{await pool.query('DELETE FROM users WHERE email_key=longhand_email_key($1)',[admin()]);return add('boss',admin())}

test('taking back the sharing permission counts, whatever else changed since the first try',()=>setup(async({pool,add})=>{
  for(const [first,again] of [[false,false],[false,true],[true,false],[true,true]]){
    const ann=await add('ann'+Number(first)+Number(again)),submission_id=randomUUID()
    const {id}=await ann.as('/posts','POST',{...story,submission_id,anonymous:first,allow_sharing:true},201)
    assert.equal((await ann.as('/posts/'+id)).allows_sharing,true)
    const r=await send(ann,'/posts',{...story,submission_id,anonymous:again,allow_sharing:false})
    assert.equal(r.status,first===again?200:409)
    assert.equal((first===again?r:r.latest).allows_sharing,false,'the answer says what is true now')
    assert.equal((await ann.as('/posts/'+id)).allows_sharing,false)
    // Asking for it in another try never gives it back.
    const late=await send(ann,'/posts',{...story,submission_id,anonymous:again,allow_sharing:true})
    assert.equal((late.latest??late).allows_sharing,false)
    assert.equal((await ann.as('/posts/'+id)).allows_sharing,false)
  }
}))

test('a story an administrator took down cannot be published again by trying again',()=>setup(async({pool,add,guest})=>{
  const chief=await boss(pool,add),ann=await add('ann'),submission_id=randomUUID(),draft={id:'d'+randomUUID().slice(0,8)}
  const {id}=await ann.as('/posts','POST',{...story,submission_id,draft,allow_sharing:true},201)
  await chief.as('/admin/posts/'+id+'/hidden','POST',{reason:'names a private person'},204)
  const tries=await Promise.all([1,2].map(()=>send(ann,'/posts',{...story,submission_id,draft,allow_sharing:false})))
  // Another tag makes another ID, and asking for a separate story changes nothing either.
  tries.push(await send(ann,'/posts',{...story,tags:['travel'],submission_id:randomUUID(),draft}),await send(ann,'/posts',{...story,tags:['food'],submission_id:randomUUID(),draft:{...draft,separate:true}}))
  for(const r of tries)assert.deepEqual([r.status,r.code],[409,'taken_down'])
  assert.equal((await live(pool,ann)).length,0)
  await chief.as('/admin/posts/'+id+'/hidden','DELETE',{reason:'fine after all'},204)
  assert.deepEqual((await live(pool,ann)).map(p=>p.id),[id])
  assert.equal((await ann.as('/posts/'+id)).allows_sharing,false)
  // Deleted for good by an administrator is no different.
  await send(chief,'/posts/'+id,{reason:'reported again'},'DELETE')
  assert.equal((await send(ann,'/posts',{...story,submission_id,draft})).code,'taken_down')
  assert.equal((await live(pool,ann)).length,0)
  // What the writer deleted themselves can be published again on purpose.
  const mine=randomUUID(),own={id:'e'+randomUUID().slice(0,8)},one=await ann.as('/posts','POST',{...story,submission_id:mine,draft:own},201)
  await ann.as('/posts/'+one.id,'DELETE',undefined,204)
  const both=await Promise.all([1,2].map(()=>send(ann,'/posts',{...story,submission_id:mine,draft:own})))
  assert.deepEqual(both.map(r=>r.status).sort(),[200,201]);assert.equal(both[0].id,both[1].id)
  assert.equal((await live(pool,ann)).length,1)
}))

test('a story is not published with a name while the saved draft holds a tick this page never saw',()=>setup(async({pool,add})=>{
  const words=(v={})=>({body,tags:[],keystroke_log:[],used_voice:false,did:'d1',...v}),refused=r=>assert.deepEqual([r.status,r.code],[409,'draft_changed'])
  const ann=await add('ann'),put=async d=>ann.as('/me/draft','PUT',{base:(await ann.as('/me/draft')).revision,draft:{last:1,clock:{t:1},picked:{},others:[],...d}})
  const publish=(draft,more={})=>send(ann,'/posts',{...story,submission_id:randomUUID(),draft:{id:'d1',...draft},...more})
  await put(words({ticks:{phone:2},undone:{phone:1}}))
  refused(await publish({}));refused(await publish({undone:{phone:1,laptop:4}}));refused(await publish({separate:true}))
  assert.equal((await live(pool,ann)).length,0)
  // The tick may belong to a version set aside, or to another story altogether.
  await put({...words({did:'d2',body:'Something else.'}),others:[words({ticks:{phone:2}})]});refused(await publish({}))
  assert.equal((await publish({id:'d3'})).status,201)
  // It counts even if it was taken back on a newer version, or if that version was thrown away.
  await put(words({did:'d5',ticks:{phone:1},undone:{phone:1}}));refused(await publish({id:'d5'}))
  const end={id:randomUUID(),did:'d6',clock:{t:1},tagged:{},picked:{},ticks:{phone:3},at:5}
  await ann.as('/me/draft/discard','POST',end,204);refused(await publish({id:'d6',undone:{phone:2}}))
  await put(words({ticks:{phone:2}}))
  // Or if its text never got here at all. Several devices add up, and nobody else is told.
  const tell=(who,stories,status=204)=>who.as('/me/draft/ticks','POST',{stories},status)
  await Promise.all([tell(ann,{d7:{phone:1,laptop:1}}),tell(ann,{d7:{phone:4}}),tell(ann,{d7:{phone:2,tablet:1},d8:{}})])
  const noted=async who=>(await who.as('/me/draft?did=d7&did=d8')).ended.filter(e=>e.id==='ticks').map(e=>[e.did,e.ticks])
  assert.deepEqual(await noted(ann),[['d7',{phone:4,laptop:1,tablet:1}]]);assert.deepEqual(await noted(await add('bob')),[])
  refused(await publish({id:'d7',undone:{phone:3,laptop:1,tablet:1}}))
  await tell(ann,{d7:{phone:-1}},400);await tell(ann,{d7:'x'},400)
  // The box can be ticked before anything is typed. That is a draft too, and nothing has ended it.
  const blank={...words({did:'d9',body:'',ticks:{phone:1}}),clock:{},keystroke_log:[],picked:{anonymous:['yes',5]}}
  await tell(ann,{d9:{phone:1}});await put(blank)
  const back=(await ann.as('/me/draft')).draft;assert.equal(back.did,'d9');assert.deepEqual(back.ticks,{phone:1})
  await ann.as('/me/draft/discard','POST',{id:randomUUID(),did:'another',clock:{t:9},tagged:{},picked:{anonymous:['yes',99]},at:6},204)
  assert.equal((await ann.as('/me/draft')).draft?.did,'d9','throwing another draft away leaves it')
  await ann.as('/me/draft/discard','POST',{id:randomUUID(),did:'d9',clock:{},tagged:{},picked:blank.picked,at:7},204)
  assert.equal((await ann.as('/me/draft')).draft,null)
  // A saved draft that was left over when another version was published stays.
  const left=words({did:'d10',body:'The version left over.'}),over=more=>({id:randomUUID(),did:'d10',clock:{t:1},tagged:{},picked:{},at:8,...more})
  await put(left);await ann.as('/me/draft/discard','POST',{...over({}),aside:['x'.repeat(41)]},400)
  assert.equal((await publish({id:'d10'},{draft_end:over({aside:['a'.repeat(32)]})})).status,201)
  assert.equal((await ann.as('/me/draft')).draft?.body,'The version left over.')
  await put(left);assert.equal((await send(ann,'/posts',{...story,body:body+' Again.',keystroke_log:typed(body.length+7),submission_id:randomUUID(),draft:{id:'d10',separate:true},draft_end:over({})})).status,201)
  assert.equal((await ann.as('/me/draft')).draft,null)
  // Nothing is in the way of posting anonymously, or of a name put back by someone who saw the tick.
  assert.equal((await publish({},{anonymous:true})).status,201)
  await put(words({did:'d4',ticks:{phone:2}}));assert.equal((await publish({id:'d4',undone:{phone:2}})).status,201)
  assert.equal((await live(pool,ann)).length,5)
}))

test('changing the tags after a lost answer finds the published story instead of adding another',()=>setup(async({pool,add})=>{
  const draft=()=>({id:randomUUID().slice(0,18)})
  for(const change of [{tags:['travel']},{experience_type:'memory'},{anonymous:true},{tags:['food'],anonymous:true},{body:body+' It worked.',keystroke_log:typed(body.length+11)}]){
    const who=await add('u'+randomUUID().slice(0,6)),d=draft()
    const {id}=await who.as('/posts','POST',{...story,submission_id:randomUUID(),draft:d,allow_sharing:true},201)
    const r=await send(who,'/posts',{...story,...change,submission_id:randomUUID(),draft:d})
    assert.deepEqual([r.status,r.code,r.latest?.id],[409,change.anonymous?'published_as':'draft_published',id],JSON.stringify(change.tags??Object.keys(change)))
    assert.equal(r.latest.same_words,!change.body)
    assert.equal((await live(pool,who)).length,1);assert.ok((await live(pool,who))[0].share_ended_at)
  }
  const ann=await add('ann'),d=draft(),first=randomUUID()
  await ann.as('/posts','POST',{...story,submission_id:first,draft:d},201)
  // Two tabs that disagree about the tags, at the same moment.
  const e=draft(),race=await Promise.all([['travel'],['food']].map(tags=>send(ann,'/posts',{...story,tags,submission_id:randomUUID(),draft:e})))
  assert.deepEqual(race.map(r=>r.status).sort(),[201,409])
  assert.equal((await live(pool,ann)).length,2)
  // Newer words of a draft whose first version is known to be published are a story of their own.
  const more={...story,body:body+' And then it rained.',keystroke_log:typed(body.length+20)},second=randomUUID()
  await ann.as('/posts','POST',{...more,submission_id:second,draft:{...d,after:first}},201)
  assert.equal((await send(ann,'/posts',{...more,tags:['family'],submission_id:randomUUID(),draft:{...d,after:first}})).status,409)
  // Asked for in so many words. Sending that twice still adds one.
  const third={...more,tags:['family'],submission_id:randomUUID(),draft:{...d,separate:true}}
  assert.deepEqual([(await send(ann,'/posts',third)).status,(await send(ann,'/posts',third)).status],[201,200])
  assert.equal((await live(pool,ann)).length,4)
}))

test('a comment sent again after a lost answer appears once and tells its reader once',()=>setup(async({pool,add,story:post})=>{
  const ann=await add('ann'),bob=await add('bob'),id=await post(ann,body),path='/posts/'+id+'/comments'
  const total=async()=>(await pool.query('SELECT count(*)::int AS n FROM comments WHERE post_id=$1',[id])).rows[0].n
  const one=randomUUID(),root=await bob.as(path,'POST',{body:'the street lamp got me',submission_id:one},201)
  assert.equal((await bob.as(path,'POST',{body:'the street lamp got me',submission_id:one},200)).id,root.id)
  const two=randomUUID(),both=await Promise.all([1,2].map(()=>send(ann,path,{body:'thank you',reply_to:root.id,submission_id:two})))
  assert.equal(both[0].id,both[1].id)
  const nested=randomUUID(),deep=await bob.as(path,'POST',{body:'any time',reply_to:both[0].id,submission_id:nested},201)
  assert.equal((await bob.as(path,'POST',{body:'any time',reply_to:both[0].id,submission_id:nested},200)).id,deep.id)
  assert.equal(await total(),3)
  assert.equal((await ann.as('/me/notifications')).items.length,2);assert.equal((await bob.as('/me/notifications')).items.length,1)
  // The same words written a second time on purpose are a second comment. So are old pages without IDs.
  await bob.as(path,'POST',{body:'any time',submission_id:randomUUID()},201);await bob.as(path,'POST',{body:'any time'},201)
  assert.equal(await total(),5)
  // Changed before trying again: both are never kept silently. A deleted one does not return.
  const r=await send(bob,path,{body:'any time at all',reply_to:both[0].id,submission_id:nested})
  assert.deepEqual([r.status,r.code,r.latest?.id],[409,'comment_posted',deep.id])
  await bob.as(path+'/'+deep.id,'DELETE',undefined,204)
  assert.deepEqual([(await send(bob,path,{body:'any time',reply_to:both[0].id,submission_id:nested})).code,await total()],['comment_deleted',5])
}))

test('nothing written while an account closes stays visible, and it returns if they stay',()=>setup(async({pool,add,story:post,guest})=>{
  const ann=await add('ann'),bob=await add('bob'),theirs=await post(bob,body)
  // Holds the story, so the comment waits while the account closes.
  const hold=await pool.connect()
  const late=[]
  try{
    await hold.query('BEGIN');await hold.query('SELECT 1 FROM posts WHERE id=$1 FOR UPDATE',[theirs])
    late.push(send(ann,'/posts/'+theirs+'/comments',{body:'too late to say this'}))
    await new Promise(r=>setTimeout(r,400))
    const closing=pool.query(`WITH u AS (UPDATE users SET delete_after=now()+interval '30 days',session_version=session_version+1 WHERE id=$1 RETURNING id) SELECT 1 FROM u`,[ann.id])
      .then(()=>pool.query('UPDATE comments SET deleted_at=now(),closed_at=now() WHERE user_id=$1 AND deleted_at IS NULL',[ann.id]))
    await new Promise(r=>setTimeout(r,300))
    await hold.query('COMMIT');await closing
  }finally{hold.release()}
  const [answer]=await Promise.all(late)
  assert.ok([201,401].includes(answer.status),String(answer.status))
  const seen=()=>guest('/posts/'+theirs+'/comments').then(r=>[r.total,r.comments.length])
  assert.deepEqual(await seen(),[0,0]);assert.equal((await guest('/posts/'+theirs)).comment_count,0)
  // Also if it were stored by an older release.
  await pool.query("INSERT INTO comments(post_id,user_id,body) VALUES($1,$2,'stray')",[theirs,ann.id])
  const stray=await post(ann,body+' stray')
  assert.deepEqual(await seen(),[0,0]);await guest('/posts/'+stray,'GET',undefined,404)
  assert.ok(!JSON.stringify(await guest('/posts')).includes(stray))
}))
test('many stories, comments and replies racing with closing the account leave nothing behind',()=>setup(async({pool,add,story:post,guest})=>{
  const bcrypt=(await import('bcrypt')).default,hash=await bcrypt.hash('correct horse',4),bob=await add('bob'),theirs=await post(bob,body)
  for(let run=0;run<6;run++){
    const ann=await add('ann'+run,undefined,hash),root=await ann.as('/posts/'+theirs+'/comments','POST',{body:'first'},201)
    const work=Array.from({length:6},(_,i)=>new Promise(r=>setTimeout(r,i*9)).then(()=>i%3===0?send(ann,'/posts',{...story,submission_id:randomUUID()}):send(ann,'/posts/'+theirs+'/comments',{body:'late '+i,...(i%3===1?{reply_to:root.id}:{})})))
    const closing=send(ann,'/me',{username:ann.name,password:'correct horse',when:'later'},'DELETE')
    const answers=await Promise.all([...work,closing])
    assert.ok(answers.every(a=>[200,201,401].includes(a.status)),answers.map(a=>a.status).join())
    for(const table of ['posts','comments'])assert.equal((await pool.query(`SELECT count(*)::int AS n FROM ${table} WHERE user_id=$1 AND deleted_at IS NULL`,[ann.id])).rows[0].n,0,table)
  }
  assert.equal((await guest('/posts/'+theirs+'/comments')).total,0)
}))

test('finding the published story also ends the draft in the account, unless it has newer words',()=>setup(async({add})=>{
  for(const [change,left] of [[{tags:['travel']},false],[{anonymous:true},false],[{body:body+' It worked.',keystroke_log:typed(body.length+11)},true]]){
    const ann=await add('u'+randomUUID().slice(0,6)),did='d'+randomUUID().slice(0,8),clock={a:2},tagged={travel:[1,3]}
    await ann.as('/me/draft','PUT',{base:0,draft:{body:change.body??body,tags:change.tags??[],keystroke_log:[],used_voice:false,did,last:1,clock,tagged,picked:{},others:[]}})
    // The first attempt was sent before the change, so it cannot end this draft by itself.
    const end=c=>({id:'s',did,clock:c,tagged:{},picked:{},at:1})
    await ann.as('/posts','POST',{...story,submission_id:randomUUID(),draft:{id:did},draft_end:end({a:1})},201)
    assert.ok((await ann.as('/me/draft')).draft)
    const r=await send(ann,'/posts',{...story,...change,submission_id:randomUUID(),draft:{id:did},draft_end:{...end(clock),tagged}})
    assert.equal(r.status,409);assert.equal(!!(await ann.as('/me/draft')).draft,left,Object.keys(change).join())
  }
}))
