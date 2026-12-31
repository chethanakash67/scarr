import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {admin,setup,publicPages} from './support.mjs'

const words='I missed the last train home and walked for two hours in the rain, laughing at myself all the way.'
const typed=body=>({body,used_voice:false,keystroke_log:[...body].map((c,i)=>[i?120+i%90:0,'.!?'.includes(c)?'s':'c'])})
const quiet=text=>assert.ok(!/been_there|reacted|"users"/.test(text),text)

test('anyone signed in can say they have been there, once, privately and apart from likes',()=>setup(async({pool,t,add,story,guest})=>{
  const writer=await add('w'),a=await add('a'),b=await add('b'),c=await add('c')
  const post=await story(writer,t+' '+words),been='/posts/'+post+'/been'
  await guest(been,'POST',undefined,401)
  await writer.as(been,'POST',undefined,400)
  await a.as('/posts/'+randomUUID()+'/been','POST',undefined,404)
  // Quick clicks and repeated requests leave one reaction.
  await Promise.all(Array.from({length:12},()=>a.as(been,'POST')))
  assert.deepEqual(await a.as(been,'POST'),{been_count:1,been_by_me:true})
  await Promise.all([b.as(been,'POST'),c.as(been,'POST')])
  const seen=await a.as('/posts/'+post)
  assert.deepEqual([seen.been_count,seen.been_by_me,seen.like_count,seen.liked_by_me],[3,true,0,false])
  // The feed says the same, and a guest sees only the total.
  assert.equal((await guest('/posts?q='+t)).posts[0].been_count,3)
  const open=JSON.stringify([await guest('/posts/'+post),await guest('/users/'+writer.name),await writer.as('/posts/'+post)])
  for(const person of [a,b,c])assert.ok(!open.includes(person.name) && !open.includes(person.id),'a reader was named')
  quiet(open)
  // The writer hears a total and no names.
  const notices=(await writer.as('/me/notifications')).items
  assert.equal(notices.length,1)
  assert.deepEqual([notices[0].kind,notices[0].total,notices[0].username,notices[0].user_id],['been',3,null,null])
  assert.ok(![a,b,c].some(p=>JSON.stringify(notices).includes(p.name)||JSON.stringify(notices).includes(p.id)))
  await writer.as('/me/settings','PATCH',{notify_been:false},204)
  assert.equal((await writer.as('/me/notifications')).items.length,0)
  // Undo, twice, and someone who is blocked.
  assert.deepEqual(await a.as(been,'DELETE'),{been_count:2,been_by_me:false})
  assert.deepEqual(await a.as(been,'DELETE'),{been_count:2,been_by_me:false})
  await writer.as('/accounts/'+a.id+'/block','POST',undefined,204)
  await a.as(been,'POST',undefined,404)
  // Reacting and undoing at once always ends with a true count.
  await Promise.all(Array.from({length:20},(_,i)=>b.as(been,i%2?'POST':'DELETE')))
  const {rows:[{n}]}=await pool.query('SELECT count(*)::int AS n FROM been_there WHERE post_id=$1',[post])
  assert.equal((await guest('/posts/'+post)).been_count,n)
  await writer.as('/posts/'+post,'DELETE',undefined,204)
  await b.as(been,'POST',undefined,404)
}))

test('a published answer links both stories, and nothing links before that',()=>setup(async({pool,t,add,story,guest})=>{
  const writer=await add('w'),reader=await add('r'),third=await add('x')
  const first=await story(writer,t+' '+words)
  const send=(who,extra,status=201)=>who.as('/posts','POST',{...typed(words+' '+t),...extra},status)
  await send(reader,{related_to:'nonsense'},400)
  assert.equal((await send(reader,{related_to:randomUUID()},409)).code,'original_gone')
  assert.deepEqual((await guest('/posts/'+first+'/related')).stories,[])
  const submission_id=randomUUID()
  const {id}=await send(reader,{related_to:first,submission_id,experience_type:'memory'})
  // Sending it again returns the same story, even once the first one is gone.
  assert.equal((await send(reader,{related_to:first,submission_id},200)).id,id)
  const list=await guest('/posts/'+first+'/related')
  assert.deepEqual([list.total,list.stories[0].id,list.stories[0].username,list.stories[0].experience_type],[1,id,reader.name,'memory'])
  const back=await guest('/posts/'+id)
  assert.deepEqual([back.related.id,back.related.username],[first,writer.name])
  assert.equal((await writer.as('/me/notifications')).items[0].kind,'related')
  // An edit can’t move the connection, so stories never point in a circle.
  const now=await reader.as('/posts/'+id)
  await reader.as('/posts/'+id,'PATCH',{body:now.body,keystroke_log:[],tags:[],revision:now.revision,related_to:id,experience_type:'failure'})
  assert.equal((await guest('/posts/'+id)).related.id,first)
  // Pages of five.
  await pool.query(`INSERT INTO posts(user_id,body,char_count,score,score_breakdown,keystroke_log,related_to,created_at)
    SELECT $1,repeat('b',90),90,0,'{"removed":0}','[]',$2,now()-i*interval '1 minute' FROM generate_series(1,11) i`,[third.id,first])
  const ids=new Set();let cursor=null
  do{
    const page=await guest('/posts/'+first+'/related'+(cursor?'?cursor='+cursor:''))
    assert.equal(page.total,12);assert.ok(page.stories.length<=5)
    page.stories.forEach(s=>ids.add(s.id));cursor=page.next_cursor
  }while(cursor)
  assert.equal(ids.size,12)
  await guest('/posts/'+first+'/related?cursor=x','GET',undefined,400)
  // Blocks hide it both ways. A removed original looks the same as a hidden one.
  await reader.as('/accounts/'+third.id+'/block','POST',undefined,204)
  assert.equal((await reader.as('/posts/'+first+'/related')).total,1)
  await writer.as('/accounts/'+reader.id+'/block','POST',undefined,204)
  assert.deepEqual((await reader.as('/posts/'+id)).related,{unavailable:true})
  assert.equal((await writer.as('/posts/'+first+'/related')).total,11)
  await reader.as('/posts/'+first+'/related','GET',undefined,404)
  await send(reader,{related_to:first},409)
  await writer.as('/posts/'+first,'DELETE',undefined,204)
  assert.deepEqual((await guest('/posts/'+id)).related,{unavailable:true})
  assert.equal((await guest('/posts/'+id)).body,now.body)
  assert.equal((await send(reader,{related_to:first,submission_id},200)).id,id)
  await pool.query('DELETE FROM users WHERE id=$1',[writer.id])
  assert.equal((await guest('/posts/'+id)).related,null)
}))

test('each kind of experience is saved, changed, cleared and checked',()=>setup(async({add,story,t,guest})=>{
  const w=await add('w')
  for(const kind of ['failure','achievement','experiment','realisation','unexpected','memory']){
    const {id}=await w.as('/posts','POST',{...typed(words+' '+kind),experience_type:kind},201)
    assert.equal((await guest('/posts/'+id)).experience_type,kind)
  }
  await w.as('/posts','POST',{...typed(words),experience_type:'boring'},400)
  const {id}=await w.as('/posts','POST',typed(words+' plain'),201)
  let p=await w.as('/posts/'+id);assert.equal(p.experience_type,null)
  const edit=async extra=>{p=await w.as('/posts/'+id);return w.as('/posts/'+id,'PATCH',{body:p.body,keystroke_log:[],tags:[],revision:p.revision,...extra})}
  assert.equal((await edit({experience_type:'memory'})).experience_type,'memory')
  // A page from before this existed says nothing about it, and changes nothing.
  assert.equal((await edit({})).experience_type,'memory')
  assert.equal((await edit({experience_type:null})).experience_type,null)
  assert.equal((await guest('/posts/'+await story(w,t+' old '+words))).experience_type,null)
}))

test('a draft is private, refuses older saves and ends when it is published or discarded',()=>setup(async({pool,add,guest})=>{
  const a=await add('a'),b=await add('b')
  const draft=(body,n)=>({...typed(body),did:'d1',last:0,clock:{tab:n},tagged:{},picked:{},tags:[],others:[]})
  await guest('/me/draft','GET',undefined,401)
  await guest('/me/draft','PUT',{base:0,draft:null},401)
  assert.equal((await a.as('/me/draft')).draft,null)
  const one=await a.as('/me/draft','PUT',{base:0,draft:{...draft('first words',1),cleared:'deleted words',audio:'x'}})
  assert.ok(!(await pool.query('SELECT content::text AS t FROM drafts WHERE user_id=$1',[a.id])).rows[0].t.match(/deleted words|audio/))
  assert.equal((await b.as('/me/draft')).draft,null)
  await a.as('/me/draft','PUT',{base:one.revision,draft:draft('first words, more',2)})
  // A slow request from before that changes nothing and gets the newest copy.
  const late=await a.as('/me/draft','PUT',{base:one.revision,draft:draft('old',1)},409)
  assert.equal(late.latest.draft.body,'first words, more')
  await a.as('/me/draft','PUT',{base:0,draft:draft('old',1)},409)
  await a.as('/me/draft','PUT',{base:late.latest.revision,draft:{...draft('x',3),body:'y'.repeat(5001)}},400)
  // Two saves from the same version: exactly one wins.
  const both=await Promise.allSettled([1,2].map(n=>a.as('/me/draft','PUT',{base:late.latest.revision,draft:draft('race '+n,3+n)})))
  assert.equal(both.filter(r=>r.status==='fulfilled').length,1)
  const end=(clock,extra={})=>({id:randomUUID(),did:'d1',clock,tagged:{},picked:{},at:Date.now(),...extra})
  // Publishing an older version keeps newer words.
  await a.as('/posts','POST',{...typed(words),draft_end:end({tab:1})},201)
  assert.match((await a.as('/me/draft')).draft.body,/race/)
  await a.as('/posts','POST',{...typed(words+' again'),draft_end:end({tab:9})},201)
  const after=await a.as('/me/draft');assert.equal(after.draft,null);assert.equal(after.ended.length,2)
  // A refused story leaves the draft alone.
  await a.as('/me/draft','PUT',{base:after.revision,draft:draft('keep me',20)})
  await a.as('/posts','POST',{...typed('too short'),draft_end:end({tab:20})},400)
  assert.equal((await a.as('/me/draft')).draft.body,'keep me')
  await b.as('/me/draft/discard','POST',end({tab:99}),204)
  assert.equal((await a.as('/me/draft')).draft.body,'keep me')
  await a.as('/me/draft/discard','POST',end({tab:20}),204)
  assert.equal((await a.as('/me/draft')).draft,null)
  // A tab that belongs to someone else is refused before it can read or write anything.
  const cross=(method,body)=>fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/me/draft',{method,headers:{cookie:a.cookie,'x-scarr-member':b.id,'content-type':'application/json'},body}).then(r=>r.status)
  assert.deepEqual([await cross('GET'),await cross('PUT',JSON.stringify({base:0,draft:null}))],[409,409])
}))

test('administrators work through reports, hide and restore stories, and leave a history',()=>setup(async({pool,t,add,story,guest})=>{
  await pool.query('DELETE FROM users WHERE email_key=longhand_email_key($1)',[admin()])
  const boss=await add('boss',admin()),bad=await add('bad'),one=await add('one'),two=await add('two')
  const post=await story(bad,t+' rude '+words),reason=t+' looked at this'
  for(const [path,method] of [['/admin/reports'],['/admin/hidden'],['/admin/history'],['/admin/posts/'+post+'/hidden','POST'],['/admin/posts/'+post+'/hidden','DELETE'],['/admin/users/'+two.id+'/suspension','POST'],['/admin/users/'+two.id,'DELETE']]){
    await one.as(path,method,method?{reason}:undefined,403);await guest(path,method,method?{reason}:undefined,401)
  }
  for(const r of ['spam','harassment','hate','impersonation','misleading','privacy','inappropriate','other']){
    const p=await story(bad,t+r+' '+words);await one.as('/reports','POST',{kind:'post',id:p,reason:r},204);await pool.query('DELETE FROM posts WHERE id=$1',[p])
  }
  await one.as('/reports','POST',{kind:'post',id:post,reason:'hate',details:t+' please look'},204)
  await two.as('/reports','POST',{kind:'member',id:bad.id,reason:'impersonation'},204)
  const list=async(status,q=t)=>(await boss.as('/admin/reports?status='+status+'&q='+q)).reports
  const [r]=(await list('pending')).filter(x=>x.post_id===post)
  assert.deepEqual([r.reporter,r.username,r.status,r.report_count,r.suspended],[one.name,bad.name,'pending',2,false])
  assert.equal((await list('pending',t+' please')).length,1)
  await boss.as('/admin/reports/'+r.id+'/status','POST',{status:'reviewing'},204)
  await boss.as('/admin/reports/'+r.id+'/status','POST',{status:'reviewing'},409)
  assert.ok((await list('reviewing')).some(x=>x.id===r.id))
  assert.ok(!(await list('pending')).some(x=>x.id===r.id))
  // Still open, so the same person can’t report it twice.
  assert.ok((await one.as('/reports','POST',{kind:'post',id:post,reason:'spam'})).already)
  const hide='/admin/posts/'+post+'/hidden'
  await boss.as(hide,'POST',{},400)
  // Two administrators at once: one change, one entry.
  const both=await Promise.allSettled([1,2].map(()=>boss.as(hide,'POST',{reason},204)))
  assert.equal(both.filter(x=>x.status==='fulfilled').length,1)
  for(const who of [guest,bad.as,one.as])await who('/posts/'+post,'GET',undefined,404)
  assert.equal((await guest('/posts?q='+t)).posts.length,0)
  assert.equal((await guest('/users/'+bad.name)).posts.length,0)
  assert.ok(!JSON.stringify(await publicPages(guest)).includes(post))
  await one.as('/posts/'+post+'/been','POST',undefined,404)
  await bad.as('/posts/'+post,'DELETE',undefined,404)
  assert.ok((await list('resolved')).some(x=>x.id===r.id && x.hidden))
  assert.equal((await boss.as('/admin/hidden')).stories.find(s=>s.id===post).reason,reason)
  await boss.as(hide,'DELETE',{reason},204)
  await boss.as(hide,'DELETE',{reason},404).catch(()=>boss.as(hide,'DELETE',{reason},409))
  assert.equal((await guest('/posts/'+post)).id,post)
  // What its writer deleted can never be brought back.
  await bad.as('/posts/'+post,'DELETE',undefined,204)
  await boss.as(hide,'DELETE',{reason},404);await boss.as(hide,'POST',{reason},404)
  await boss.as('/admin/users/'+bad.id+'/suspension','POST',{reason},204)
  assert.equal((await bad.as('/auth/me')).user,null)
  await boss.as('/admin/users/'+bad.id+'/suspension','POST',{reason},409)
  await boss.as('/admin/users/'+bad.id+'/suspension','DELETE',{reason},204)
  await boss.as('/admin/users/'+two.id,'DELETE',{reason},204)
  const log=(await boss.as('/admin/history?q='+t)).actions
  assert.deepEqual(log.map(e=>e.action),['delete_account','restore_account','suspend_account','restore_story','hide_story','report_reviewing'])
  assert.ok(log.every(e=>e.admin_name===boss.name))
  assert.deepEqual(log.find(e=>e.action==='hide_story').previous,{hidden:false})
  // The entry about a deleted account stays.
  assert.equal(log[0].target_name,two.name)
  assert.ok(!JSON.stringify(await bad.as('/me/notifications','GET',undefined,401).catch(()=>'')).includes(one.name))
  await pool.query('DELETE FROM moderation_log WHERE admin_id=$1',[boss.id])
}))
