import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {admin,setup} from './support.mjs'

const typed=n=>Array.from({length:n},(_,i)=>[i%7?140:600,'c'])
const body='On the first morning at the tea stall I burned the milk twice and gave away six free cups of tea.'
const story={body,keystroke_log:typed(body.length)}
const api='http://127.0.0.1:'+(process.env.PORT||4000)

test('trying to publish again returns the first post, and a new submission makes a new one',()=>setup(async({pool,add})=>{
  const ann=await add('ann'),bob=await add('bob')
  const count=async()=>(await pool.query('SELECT count(*)::int AS n FROM posts WHERE user_id=$1',[ann.id])).rows[0].n
  const submission_id=randomUUID()
  const first=await ann.as('/posts','POST',{...story,submission_id},201)
  const again=await ann.as('/posts','POST',{...story,submission_id},200)
  assert.deepEqual(again,first)
  assert.equal(await count(),1)
  // Another member may hold the same ID. It is only unique for one writer.
  assert.notEqual((await bob.as('/posts','POST',{...story,submission_id},201)).id,first.id)
  // The same words sent on purpose are a second post. So are posts from pages without IDs.
  await ann.as('/posts','POST',{...story,submission_id:randomUUID()},201)
  await ann.as('/posts','POST',story,201);await ann.as('/posts','POST',story,201)
  assert.equal(await count(),4)
  // Two attempts at the same moment still make one post.
  const both=randomUUID(),ids=await Promise.all([1,2].map(async()=>{
    const r=await fetch(api+'/posts',{method:'POST',headers:{cookie:ann.cookie,'content-type':'application/json'},body:JSON.stringify({...story,submission_id:both})})
    return (await r.json()).id
  }))
  assert.equal(ids[0],ids[1])
  assert.equal(await count(),5)
  await ann.as('/posts/'+first.id,'DELETE',undefined,204)
  assert.notEqual((await ann.as('/posts','POST',{...story,submission_id},201)).id,first.id)
  await ann.as('/posts','POST',{...story,submission_id:'nope'},400)
}))

test('a tab opened for one member cannot change anything as another',()=>setup(async({pool,add})=>{
  const ann=await add('ann'),cat=await add('cat')
  const send=(path,method,payload,member)=>fetch(api+path,{method,headers:{cookie:cat.cookie,'content-type':'application/json',...(member?{'x-scarr-member':member}:{})},body:JSON.stringify(payload)})
  const {id}=await cat.as('/posts','POST',story,201)
  for(const [path,method,payload] of [['/posts','POST',story],['/posts/'+id+'/comments','POST',{body:'hello'}],['/me/settings','PATCH',{show_replies:true}],['/posts/'+id,'DELETE'],['/auth/logout-all','POST']]){
    const r=await send(path,method,payload,ann.id)
    assert.equal(r.status,409,path)
    assert.equal((await r.json()).code,'other_account')
  }
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM posts WHERE user_id=ANY($1::uuid[]) AND deleted_at IS NULL',[[ann.id,cat.id]])).rows[0].n,1)
  // Reading, signing out and the right member all work.
  assert.equal((await send('/auth/me','GET',undefined,ann.id)).status,200)
  assert.equal((await send('/auth/logout','POST',undefined,ann.id)).status,204)
  assert.equal((await send('/posts/'+id+'/comments','POST',{body:'hello'},cat.id)).status,201)
}))

test('an edit from an older version is refused and shows the saved one',()=>setup(async({add,guest})=>{
  const ann=await add('ann')
  const {id}=await ann.as('/posts','POST',story,201),path='/posts/'+id
  assert.equal((await ann.as(path)).revision,0)
  assert.equal((await guest(path)).revision,null)
  const one={body:body+' I still laugh.',keystroke_log:typed(16),tags:['technical'],revision:0}
  const two={body:body+' Nobody minded.',keystroke_log:typed(16),tags:[],revision:0}
  const race=await Promise.all([one,two].map(p=>fetch(api+path,{method:'PATCH',headers:{cookie:ann.cookie,'content-type':'application/json'},body:JSON.stringify(p)}).then(async r=>[r.status,await r.json()])))
  assert.deepEqual(race.map(r=>r[0]).sort(),[200,409])
  const saved=race.find(r=>r[0]===200)[1],refused=race.find(r=>r[0]===409)[1]
  assert.equal(refused.code,'edited_elsewhere')
  assert.deepEqual(refused.latest,saved)
  assert.equal(saved.revision,1)
  const now=await ann.as(path)
  assert.deepEqual([now.body,now.tags],[saved.body,saved.tags])
  // Sending the winner again after a lost answer is not a conflict.
  const winner=race[0][0]===200?one:two
  assert.deepEqual(await ann.as(path,'PATCH',winner),saved)
  // The next edit starts from the version it got back.
  assert.equal((await ann.as(path,'PATCH',{body:saved.body,keystroke_log:[],tags:['food'],revision:1})).revision,2)
}))

test('closing an old report leaves a newer complaint open',()=>setup(async({pool,add,story})=>{
  await pool.query('DELETE FROM users WHERE email_key=longhand_email_key($1)',[admin()])
  const boss=await add('boss',admin()),bad=await add('bad'),one=await add('one'),two=await add('two')
  const post=await story(bad,'x'.repeat(90)),about={kind:'post',id:post,reason:'spam'}
  const open=async()=>{const r=await boss.as('/admin/reports');return {...r,mine:r.reports.filter(x=>x.username===bad.name)}}
  const close=(id,as_of,status=204)=>boss.as('/admin/reports/'+id+'/close','POST',as_of?{as_of}:undefined,status)
  await one.as('/reports','POST',about,204)
  const stale=await open()
  await close(stale.mine[0].id,stale.as_of)
  await one.as('/reports','POST',{...about,reason:'hate'},204)
  await close(stale.mine[0].id,stale.as_of,404)
  assert.deepEqual((await open()).mine.map(r=>r.reason),['hate'])
  // A complaint that arrived after the list was loaded has not been read by anyone yet.
  const seen=await open()
  await new Promise(r=>setTimeout(r,20))
  await two.as('/reports','POST',{...about,reason:'danger'},204)
  await close(seen.mine[0].id,seen.as_of)
  assert.deepEqual((await open()).mine.map(r=>r.reason),['danger'])
  // Those in the same list still close together.
  await one.as('/reports','POST',about,204)
  const both=await open()
  assert.equal(both.mine.length,2)
  await close(both.mine[0].id,both.as_of)
  assert.equal((await open()).mine.length,0)
}))

test('settings change only what was sent',()=>setup(async({add})=>{
  const ann=await add('ann'),set=(s,status=204)=>ann.as('/me/settings','PATCH',s,status),get=()=>ann.as('/me/settings')
  await set({show_replies:true,dob:'1998-03-05',show_birthday:true,notify_likes:false})
  await set({home_feed:'latest'})
  const now=await get()
  assert.deepEqual([now.show_replies,now.dob,now.show_birthday,now.notify_likes,now.home_feed],[true,'1998-03-05',true,false,'latest'])
  await set({show_replies:false});await set({home_feed:'top'})
  assert.equal((await get()).show_replies,false)
  await set({dob:null})
  assert.deepEqual([(await get()).dob,(await get()).show_birthday],[null,false])
  await set({show_birthday:true})
  assert.equal((await get()).show_birthday,false)
  await set({});await set({home_feed:'nope'},400)
}))

test('a link opens any reply of a long conversation, with the rest reachable both ways',()=>setup(async({pool,add,story,guest})=>{
  const ann=await add('ann'),bob=await add('bob'),post=await story(ann,'z'.repeat(100)),at='/posts/'+post+'/comments'
  const root=await ann.as(at,'POST',{body:'root'},201)
  const {rows}=await pool.query(`INSERT INTO comments(post_id,user_id,body,thread_id,reply_to,created_at)
    SELECT $1,$2,'reply '||i,$3,$3,now()+i*interval '1 second' FROM generate_series(1,150) i RETURNING id,body`,[post,bob.id,root.id])
  const id=n=>rows.find(r=>r.body==='reply '+n).id
  for(const n of [1,3,100,101,150]){
    const page=await guest(at+'?focus='+id(n)),thread=page.comments[0]
    assert.equal(page.found,true)
    assert.equal(thread.id,root.id)
    const seen=thread.replies.map(r=>r.body)
    assert.equal(seen.filter(b=>b==='reply '+n).length,1,'reply '+n)
    assert.ok(seen.length<=21)
    let {earlier_cursor:up,replies_cursor:down}=thread
    while(up){const r=await guest(at+'/'+root.id+'/replies?before='+encodeURIComponent(up));seen.unshift(...r.replies.map(x=>x.body));up=r.earlier_cursor}
    while(down){const r=await guest(at+'/'+root.id+'/replies?cursor='+encodeURIComponent(down));seen.push(...r.replies.map(x=>x.body));down=r.replies_cursor}
    assert.deepEqual(seen,Array.from({length:150},(_,i)=>'reply '+(i+1)))
  }
  // A deleted target says so and still shows what was around it.
  await bob.as(at+'/'+id(101),'DELETE',undefined,204)
  const gone=await guest(at+'?focus='+id(101))
  assert.equal(gone.found,false)
  const near=gone.comments[0].replies.map(r=>r.body)
  assert.ok(near.includes('reply 100') && near.includes('reply 102') && !near.includes('reply 101'))
  assert.equal((await guest(at+'?focus='+randomUUID())).found,false)
  assert.equal((await guest(at)).found,undefined)
}))

test('a member’s own comments name whom they answered, unless that person is hidden',()=>setup(async({add,story})=>{
  const ann=await add('ann'),bob=await add('bob'),cat=await add('cat'),post=await story(ann,'z'.repeat(100)),at='/posts/'+post+'/comments'
  const say=(who,body,reply_to)=>who.as(at,'POST',{body,...(reply_to?{reply_to}:{})},201)
  const root=await say(cat,'cat speaks'),reply=await say(bob,'to cat',root.id)
  await say(bob,'on the post');await say(bob,'to myself',reply.id)
  const list=async()=>Object.fromEntries((await bob.as('/accounts/'+bob.id+'/replies')).replies.map(r=>[r.body,[r.username,r.is_reply,r.reply_to_username]]))
  assert.deepEqual(await list(),{'to cat':[ann.name,true,cat.name],'on the post':[ann.name,false,null],'to myself':[ann.name,true,bob.name]})
  await bob.as('/accounts/'+cat.id+'/block','POST',undefined,204)
  assert.deepEqual((await list())['to cat'],[ann.name,true,null])
  await bob.as('/accounts/'+cat.id+'/block','DELETE',undefined,204)
  await cat.as(at+'/'+root.id,'DELETE',undefined,204)
  assert.deepEqual((await list())['to cat'],[ann.name,true,null])
}))

test('search engines get public posts and writers only',()=>setup(async({pool,add,story,guest})=>{
  const ann=await add('ann'),quiet=await add('quiet'),off=await add('off')
  const live=await story(ann,'z'.repeat(100)),gone=await story(ann,'y'.repeat(100));await story(off,'x'.repeat(100))
  await pool.query('UPDATE posts SET deleted_at=now() WHERE id=$1',[gone]);await pool.query('UPDATE users SET suspended_at=now() WHERE id=$1',[off.id])
  const {posts,people}=await guest('/public-pages')
  assert.ok(posts.includes(live) && !posts.includes(gone))
  assert.ok(people.includes(ann.name) && !people.includes(quiet.name) && !people.includes(off.name))
}))
