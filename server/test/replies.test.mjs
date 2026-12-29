import test from 'node:test'
import assert from 'node:assert/strict'
import {setup} from './support.mjs'

test('members reply to comments, hear about it and find it on their profile',()=>setup(async({pool,t,add,story,guest})=>{
  const [ann,bob,cat]=[await add('ann'),await add('bob'),await add('cat')]
  const post=await story(ann,'z'.repeat(100)),other=await story(ann,'y'.repeat(100))
  const at='/posts/'+post+'/comments'
  const say=(who,body,reply_to,status=201)=>who.as(at,'POST',{body,...(reply_to?{reply_to}:{})},status)
  const root=await say(bob,'first thought')
  assert.equal(root.reply_to,null)
  const one=await say(ann,'thank you',root.id)
  assert.deepEqual([one.thread_id,one.reply_to,one.reply_to_username],[root.id,root.id,bob.name])
  // An answer to a reply stays in the same conversation and names whom it answers.
  const two=await say(cat,'me too',one.id)
  assert.deepEqual([two.thread_id,two.reply_to,two.reply_to_username],[root.id,one.id,ann.name])
  let page=await guest(at)
  assert.equal(page.total,3)
  assert.equal(page.comments.length,1)
  assert.deepEqual(page.comments[0].replies.map(r=>r.body),['thank you','me too'])
  assert.equal((await guest('/posts/'+post)).comment_count,3)

  // The target must be a live comment on this very post.
  await ann.as('/posts/'+other+'/comments','POST',{body:'wrong place',reply_to:root.id},404)
  await say(ann,'nobody',crypto.randomUUID(),404)
  await ann.as(at,'POST',{body:'x',reply_to:'nope'},400)
  await guest(at,'POST',{body:'x',reply_to:root.id},401)

  // Bob hears about Ann's reply. Ann owns the post, so Cat's answer to her counts once.
  const kinds=async who=>(await who.as('/me/notifications')).items.map(n=>n.kind+':'+n.comment)
  assert.deepEqual(await kinds(bob),['reply:thank you'])
  assert.deepEqual((await kinds(ann)).sort(),['comment:first thought','reply:me too'])
  assert.equal((await bob.as('/me/notifications')).items[0].comment_id,one.id)
  const mine=await bob.as('/me/replies')
  assert.deepEqual(mine.replies.map(r=>[r.body,r.excerpt,r.username]),[['thank you','first thought',ann.name]])
  assert.equal((await bob.as('/me/replies?q=THANK')).replies.length,1)
  assert.equal((await bob.as('/me/replies?q=zebra')).replies.length,0)
  await guest('/me/replies','GET',undefined,401)

  // More than three replies arrive in pages, without gaps or repeats.
  for(let i=0;i<24;i++)await say(i%2?ann:cat,'reply '+i,root.id)
  page=await guest(at)
  const seen=page.comments[0].replies.map(r=>r.id)
  assert.equal(seen.length,3)
  let cursor=page.comments[0].replies_cursor
  while(cursor){
    const more=await guest(at+'/'+root.id+'/replies?cursor='+encodeURIComponent(cursor))
    seen.push(...more.replies.map(r=>r.id));cursor=more.replies_cursor
  }
  assert.equal(seen.length,26)
  assert.equal(new Set(seen).size,26)

  // A notification opens the right conversation even when it is not on the first page.
  for(let i=0;i<12;i++)await say(cat,'newer '+i)
  assert.ok(!(await guest(at)).comments.some(c=>c.id===root.id))
  const focused=await guest(at+'?focus='+two.id)
  assert.equal(focused.comments[0].id,root.id)
  assert.ok(focused.comments[0].replies.some(r=>r.id===two.id))
  assert.equal((await guest(at+'?focus=nonsense')).comments.length,10)
  // Walking every page from a focused start still shows each comment once.
  const roots=new Set(focused.comments.map(c=>c.id))
  for(let next=focused.next_cursor;next;){
    const more=await guest(at+'?cursor='+encodeURIComponent(next))
    more.comments.forEach(c=>roots.add(c.id));next=more.next_cursor
  }
  assert.equal(roots.size,13)

  // Deleting a comment keeps other people's replies and hides its words and author.
  await bob.as(at+'/'+root.id,'DELETE',undefined,204)
  const gone=(await guest(at+'?focus='+two.id)).comments[0]
  assert.equal(gone.unavailable,true)
  assert.ok(!JSON.stringify({...gone,replies:[]}).includes('first thought') && gone.username===undefined)
  assert.equal(gone.replies.find(r=>r.id===one.id).reply_to_username,null)
  await say(ann,'too late',root.id,404)
  assert.equal((await bob.as('/me/replies')).replies.length,0)
  assert.deepEqual(await kinds(bob),[])

  // A lone deleted comment disappears.
  const lone=await say(bob,'oops')
  await bob.as(at+'/'+lone.id,'DELETE',undefined,204)
  assert.ok(!(await guest(at)).comments.some(c=>c.id===lone.id))
}))

test('blocks and removed accounts leave other replies in place',()=>setup(async({pool,add,story,guest})=>{
  const [ann,bob,cat]=[await add('ann'),await add('bob'),await add('cat')]
  const post=await story(ann,'z'.repeat(100)),at='/posts/'+post+'/comments'
  const root=await bob.as(at,'POST',{body:'from bob'},201)
  const reply=await cat.as(at,'POST',{body:'from cat',reply_to:root.id},201)
  await cat.as('/accounts/'+bob.id+'/block','POST',undefined,204)
  const seen=(await cat.as(at)).comments[0]
  assert.equal(seen.unavailable,true)
  assert.equal(seen.replies[0].reply_to_username,null)
  assert.ok(!JSON.stringify(seen).includes(bob.name))
  await cat.as(at,'POST',{body:'again',reply_to:root.id},404)
  // Bob cannot see Cat either, and is not told about the reply.
  const theirs=await bob.as(at)
  assert.deepEqual([theirs.total,theirs.comments[0].replies.length],[1,0])
  assert.equal((await bob.as('/me/replies')).replies.length,0)
  assert.equal((await bob.as('/me/notifications')).items.length,0)
  await pool.query('DELETE FROM users WHERE id=$1',[bob.id])
  const left=await guest(at)
  assert.deepEqual([left.total,left.comments.map(c=>c.body)],[1,['from cat']])
  // The surviving reply can start its own conversation.
  assert.equal((await ann.as(at,'POST',{body:'hello cat',reply_to:reply.id},201)).thread_id,reply.id)
}))

test('people are found by name or username, never by email',()=>setup(async({pool,t,add,guest})=>{
  const ann=await add('ann'),bob=await add('bob','hidden'+t+'@example.invalid'),boss=await add('cut')
  await pool.query('UPDATE users SET display_name=$2 WHERE id=$1',[bob.id,'Élodie '+t])
  await pool.query('UPDATE users SET suspended_at=now() WHERE id=$1',[boss.id])
  const find=async(q,who=guest)=>(await who('/people?q='+encodeURIComponent(q))).people.map(p=>p.username)
  assert.deepEqual(await find(ann.name),[ann.name])
  assert.deepEqual(await find('@'+ann.name.toUpperCase()),[ann.name])
  assert.deepEqual(await find('élodie '+t),[bob.name])
  assert.deepEqual(await find('hidden'+t),[])
  assert.deepEqual(await find('example.invalid'),[])
  assert.deepEqual(await find(t),[ann.name,bob.name])
  assert.deepEqual(await find(''),[])
  assert.deepEqual(await find('%'),[])
  const [person]=(await guest('/people?q='+ann.name)).people
  assert.deepEqual(Object.keys(person).sort(),['avatar_version','display_name','followed_by_me','headline','id','username'])
  await ann.as('/accounts/'+bob.id+'/block','POST',undefined,204)
  assert.deepEqual(await find(t,ann.as),[ann.name])
  for(let i=0;i<23;i++)await add('n'+String(i).padStart(2,'0'))
  const all=[]
  let cursor=''
  do{
    const page=await guest('/people?q='+t+(cursor?'&cursor='+encodeURIComponent(cursor):''))
    all.push(...page.people.map(p=>p.username));cursor=page.next_cursor
  }while(cursor)
  assert.equal(all.length,25)
  assert.equal(new Set(all).size,25)
  await guest('/people?cursor=bad&q=x','GET',undefined,400)
}))

test('spoken posts are scored from pauses and fillers and keep the log private',()=>setup(async({pool,add,guest})=>{
  const ann=await add('ann')
  const body='Yeah yeah so I went to the station, um, and I waited there for almost two hours before the train came.'
  const voice_log=[[0,2],[400,5],[1600,2],[300,4],[1200,3],[700,5]]
  const send=(extra,status=201)=>ann.as('/posts','POST',{body,keystroke_log:[],used_voice:true,...extra},status)
  const made=await send({voice_log})
  assert.ok(made.score>2 && made.score<=5,'score '+made.score)
  const shown=await guest('/posts/'+made.id)
  assert.equal(shown.voice_log,undefined)
  assert.deepEqual([shown.score,shown.made,shown.score_breakdown],[null,'spoken',undefined])
  assert.equal((await ann.as('/posts/'+made.id)).score,made.score)
  assert.equal((await ann.as('/users/'+ann.name)).user.average_score,made.score)
  assert.equal((await guest('/users/'+ann.name)).user.average_score,null)
  assert.deepEqual((await pool.query('SELECT voice_log FROM posts WHERE id=$1',[made.id])).rows[0].voice_log,voice_log)
  // Without a voice log there is nothing to judge. That is said, and does not count as zero.
  const old=await send({})
  assert.deepEqual([old.score,(await guest('/posts/'+old.id)).made],[null,'both'])
  assert.equal((await ann.as('/users/'+ann.name)).user.average_score,made.score)
  await send({voice_log:[[-1,2]]},400)
  await send({voice_log:[[5,'words']]},400)
  // A voice log cannot stand in for typing history on a post that claims to be typed.
  await send({voice_log,used_voice:false},400)
}))
