import {test} from 'node:test'
import assert from 'node:assert/strict'
import {setup} from './support.mjs'

test('likes, comments and follows notify the right person and respect every choice',()=>setup(async({pool,t,add,story,guest})=>{
  const me=await add('me'),a=await add('a'),b=await add('b')
  const post=await story(me,t+' mine '+'x'.repeat(90)),theirs=await story(a,t+' theirs '+'x'.repeat(90))
  const list=async(who=me)=>(await who.as('/me/notifications')).items
  const unread=async(who=me)=>(await who.as('/me/notifications/unread')).unread
  for(const path of ['','/unread'])await guest('/me/notifications'+path,'GET',undefined,401)
  await guest('/me/notifications/seen','POST',{as_of:new Date().toISOString()},401)
  assert.deepEqual(await list(),[])
  // My own activity, and activity on other people's posts, is not news.
  await me.as('/posts/'+post+'/like','POST')
  await me.as('/posts/'+post+'/comments','POST',{body:'my own'},201)
  await b.as('/posts/'+theirs+'/like','POST')
  assert.equal(await unread(),0)
  await a.as('/posts/'+post+'/like','POST')
  await b.as('/posts/'+post+'/like','POST')
  const comment=(await a.as('/posts/'+post+'/comments','POST',{body:'well said'},201)).id
  await b.as('/users/'+me.name+'/follow','POST')
  let items=await list()
  assert.deepEqual(items.map(n=>[n.kind,n.username,n.total,n.unread]),[['follow',b.name,1,true],['comment',a.name,1,true],['like',b.name,2,true]])
  assert.equal(items[1].comment,'well said')
  assert.equal(items[2].post_id,post)
  assert.ok(!JSON.stringify(items).includes('@example.invalid'))
  assert.equal(await unread(),3)
  assert.equal(await unread(a),1)
  // Seen only moves forward, and never past now.
  const {as_of}=await me.as('/me/notifications')
  await me.as('/me/notifications/seen','POST',{as_of:'soon'},400)
  await me.as('/me/notifications/seen','POST',{as_of},204)
  assert.equal(await unread(),0)
  await me.as('/me/notifications/seen','POST',{as_of:'2000-01-01T00:00:00.000Z'},204)
  assert.equal(await unread(),0)
  await me.as('/me/notifications/seen','POST',{as_of:'2999-01-01T00:00:00.000Z'},204)
  await new Promise(r=>setTimeout(r,20))
  await a.as('/users/'+me.name+'/follow','POST')
  assert.equal(await unread(),1)
  assert.deepEqual((await list()).map(n=>n.unread),[true,false,false,false])
  // Undoing something takes its notification away.
  await a.as('/users/'+me.name+'/follow','DELETE')
  await b.as('/posts/'+post+'/like','DELETE')
  await a.as('/posts/'+post+'/comments/'+comment,'DELETE',undefined,204)
  assert.deepEqual((await list()).map(n=>[n.kind,n.username,n.total]),[['follow',b.name,1],['like',a.name,1]])
  const prefs={dob:null,show_birthday:false,home_feed:'latest'}
  await me.as('/me/settings','PATCH',{...prefs,notify_likes:false},204)
  assert.deepEqual((await list()).map(n=>n.kind),['follow'])
  // A save that does not mention a switch leaves it alone.
  await me.as('/me/settings','PATCH',prefs,204)
  const saved=await me.as('/me/settings')
  assert.deepEqual([saved.notify_likes,saved.notify_comments,saved.notify_follows],[false,true,true])
  await me.as('/me/settings','PATCH',{...prefs,notify_likes:true,notify_follows:false},204)
  assert.deepEqual((await list()).map(n=>n.kind),['like'])
  await me.as('/accounts/'+a.id+'/block','POST',undefined,204)
  assert.deepEqual(await list(),[])
  await me.as('/accounts/'+a.id+'/block','DELETE',undefined,204)
  // Pages never repeat or skip, even when many arrive in the same instant.
  await pool.query("INSERT INTO comments(post_id,user_id,body,created_at) SELECT $1,$2,'n'||i,now() FROM generate_series(1,45) i",[post,b.id])
  const keys=[];let cursor=''
  do{
    const page=await me.as('/me/notifications'+(cursor&&'?cursor='+cursor))
    keys.push(...page.items.map(n=>n.key));cursor=page.next_cursor
  }while(cursor)
  assert.equal(keys.length,46)
  assert.equal(new Set(keys).size,46)
  await me.as('/me/notifications?cursor=nonsense','GET',undefined,400)
  await me.as('/posts/'+post,'DELETE',undefined,204)
  assert.deepEqual(await list(),[])
}))
