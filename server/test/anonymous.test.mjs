import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {admin,setup,publicPages} from './support.mjs'

const typed=body=>({body,used_voice:false,keystroke_log:[...body].map((c,i)=>[i?120+i%90:0,'.!?'.includes(c)?'s':'c'])})
const words=' I told nobody at home that I had failed the exam, and then my sister found the letter in my bag.'
const photo=randomUUID()
/** Cursors are only packed text, so read what is inside them too. */
const open=value=>JSON.stringify(value,(_k,v)=>typeof v==='string' && /^[\w-]{20,}$/.test(v)?v+' '+Buffer.from(v,'base64url').toString():v)
async function boss(pool,add){
  await pool.query('DELETE FROM users WHERE email_key=longhand_email_key($1)',[admin()])
  return add('boss',admin())
}

test('nothing tells who wrote an anonymous story, whoever asks and whatever they do',()=>setup(async({pool,t,add,story,guest})=>{
  const ghost=await add('ghost'),reader=await add('reader'),other=await add('other'),chief=await boss(pool,add)
  await pool.query('UPDATE users SET avatar_version=$2,show_replies=true WHERE id=$1',[ghost.id,photo])
  const own=await story(ghost,t+' signed'+words)
  const accounts=async who=>[await who('/users/'+ghost.name),(await who('/people?q='+ghost.name)).people]
  const before={guest:await accounts(guest),reader:await accounts(reader.as),admin:(await chief.as('/admin/users?q='+ghost.name)).people,
    writers:await guest('/writers'),pages:(await publicPages(guest)).people}

  const first=(await ghost.as('/posts','POST',{...typed(t+' hidden one'+words),anonymous:true,allow_sharing:true},201)).id
  const second=(await ghost.as('/posts','POST',{...typed(t+' hidden two'+words),anonymous:true,related_to:first,tags:['technical'],experience_type:'failure'},201)).id
  const theirs=await story(other,t+' theirs'+words)
  const answer=(await ghost.as('/posts','POST',{...typed(t+' hidden answer'+words),anonymous:true,related_to:theirs},201)).id
  const [question]=[await reader.as('/posts/'+first+'/comments','POST',{body:'how did your sister react?'},201)]
  const reply=await ghost.as('/posts/'+first+'/comments','POST',{body:'she laughed and hugged me',reply_to:question.id},201)
  const root=await ghost.as('/posts/'+first+'/comments','POST',{body:'thank you all for reading'},201)
  const back=await reader.as('/posts/'+first+'/comments','POST',{body:'that is lovely',reply_to:root.id},201)
  assert.deepEqual([reply.user_id,reply.username,reply.display_name,reply.by_author,reply.is_mine],[null,null,null,true,true])
  assert.deepEqual([back.username,back.by_author,back.reply_to_username,back.reply_to_author],[reader.name,false,null,true])

  // Publishing without a name changes nothing that others can see about the account.
  const now={guest:await accounts(guest),reader:await accounts(reader.as),admin:(await chief.as('/admin/users?q='+ghost.name)).people,writers:await guest('/writers'),pages:(await publicPages(guest)).people}
  // Other tests may publish meanwhile, so these public lists are compared for this account alone.
  for(const x of [now,before]){x.writers=x.writers.filter(p=>p.id===ghost.id);x.pages=x.pages.filter(n=>n===ghost.name)}
  assert.equal(before.pages.length,1)
  assert.deepEqual(now.guest,before.guest);assert.deepEqual(now.reader,before.reader);assert.deepEqual(now.admin,before.admin)
  // A busy list may have moved on, but it never counts the anonymous stories.
  for(const p of now.writers)assert.equal(p.post_count,1)
  assert.deepEqual(now.pages,before.pages)

  // Everything others can read or cause. Only pages about the account itself may name it.
  await reader.as('/reports','POST',{kind:'post',id:first,reason:'privacy',details:'names a school'},204)
  await reader.as('/reports','POST',{kind:'comment',id:reply.id,reason:'other'},204)
  const secrets=[ghost.id,ghost.name,photo]
  const clean=(what,value)=>{for(const s of secrets)assert.ok(!open(value).includes(s),what+' shows the writer')}
  const lists=['/posts?q='+t+'%20hidden','/posts?sort=latest','/posts?sort=top','/posts?sort=for-you','/posts/'+first,'/posts/'+second,'/posts/'+answer,'/posts/'+first+'/related','/posts/'+theirs+'/related',
    '/posts/'+first+'/comments','/posts/'+first+'/comments?focus='+reply.id,'/posts/'+first+'/comments/'+question.id+'/replies','/search?q='+t+'%20hidden','/accounts/'+reader.id+'/replies','/public-pages']
  await pool.query('UPDATE posts SET deleted_at=now() WHERE id=$1',[own])
  await reader.as('/posts/'+first+'/bookmark','POST',undefined,204)
  const mine=['/me/bookmarks','/me/notifications','/me/replies','/me/export','/accounts/'+reader.id+'/replies']
  for(const [who,ask,paths] of [['guest',guest,lists],['member',reader.as,[...lists,...mine]],['other writer',other.as,[...lists,...mine]],
    ['administrator',chief.as,[...lists,'/admin/reports','/admin/reports?q='+t+'ghost','/admin/hidden','/admin/shareable','/admin/history','/admin/summary']]])
    {for(const path of paths)clean(who+' '+path,await ask(path));clean(who+' sitemap',await publicPages(ask))}
  for(const [path,method] of [['/like','POST'],['/been','POST'],['/like','DELETE'],['/been','DELETE']])clean(path,await reader.as('/posts/'+first+path,method))
  for(const p of (await guest('/posts?q='+t+'%20hidden')).posts)
    assert.deepEqual([p.user_id,p.username,p.display_name,p.avatar_version,p.is_anonymous,p.is_mine,p.followed_by_me,p.score,p.allows_sharing],[null,null,null,null,true,false,false,null,null])
  // Their own list of comments shows what they said as the author only to themselves.
  assert.equal((await guest('/accounts/'+ghost.id+'/replies')).replies.length,0)
  assert.equal((await ghost.as('/accounts/'+ghost.id+'/replies')).replies.length,2)
  assert.equal((await chief.as('/admin/reports?q='+t+'ghost')).reports.length,0)

  // Notifications say what happened without a name.
  const notices=(await reader.as('/me/notifications')).items,told=(await other.as('/me/notifications')).items
  assert.deepEqual(notices.map(n=>[n.kind,n.username,n.comment]),[['reply',null,'she laughed and hugged me']])
  assert.deepEqual(told.filter(n=>n.kind==='related').map(n=>[n.username,n.post_id]),[[null,answer]])

  // Following, appreciating or blocking the account changes nothing about the stories. If it did, that would tell.
  await pool.query('UPDATE posts SET deleted_at=NULL WHERE id=$1',[own])
  // A story by someone else, a little newer. A follow or appreciation that lifted the anonymous ones would pass it.
  await pool.query("UPDATE posts SET created_at=now()-interval '3 hours' WHERE id=ANY($1::uuid[])",[[first,second,answer]])
  await story(other,t+' hidden by nobody'+words)
  const look=async()=>JSON.stringify([await reader.as('/posts?q='+t+'%20hidden&sort=for-you'),await reader.as('/posts?q='+t+'%20hidden&sort=top'),await reader.as('/posts/'+first),
    await reader.as('/search?q='+t+'%20hidden'),await reader.as('/posts/'+first+'/comments'),await reader.as('/posts/'+theirs+'/related'),await reader.as('/me/notifications').then(n=>n.items)])
  const plain=await look()
  await reader.as('/users/'+ghost.name+'/follow','POST');await reader.as('/accounts/'+ghost.id+'/appreciation','POST')
  assert.equal(await look(),plain,'following')
  assert.equal((await reader.as('/posts?sort=following&q='+t)).posts.map(p=>p.id).join(),own)
  await reader.as('/accounts/'+ghost.id+'/block','POST',undefined,204)
  assert.equal(await look(),plain,'blocking')
  await reader.as('/posts/'+first+'/like','POST');await reader.as('/posts/'+first+'/comments','POST',{body:'still here'},201)
  await reader.as('/accounts/'+ghost.id+'/block','DELETE',undefined,204)
  // The other way round as well: the writer blocks a reader, who must not notice. The writer is left in peace.
  const again=await look()
  await ghost.as('/accounts/'+reader.id+'/block','POST',undefined,204)
  assert.equal(await look(),again,'being blocked')
  assert.equal((await ghost.as('/me/notifications')).items.length,0)
}))

test('a writer manages their anonymous stories alone, and the choice is final',()=>setup(async({pool,t,add,story,guest})=>{
  const ann=await add('ann'),bob=await add('bob')
  const send=typed(t+' quiet'+words),submission_id=randomUUID()
  await guest('/posts','POST',{...send,anonymous:true},401)
  await ann.as('/posts','POST',{...send,anonymous:'yes'},400)
  const {id}=await ann.as('/posts','POST',{...send,submission_id,anonymous:true},201)
  const named=(await ann.as('/posts','POST',typed(t+' loud'+words),201)).id
  await bob.as('/posts/'+id+'/like','POST')
  const list=await ann.as('/me/anonymous')
  assert.deepEqual([list.posts.map(p=>p.id),list.totals],[[id],{stories:1,likes:1,been:0,comments:0}])
  assert.deepEqual([list.posts[0].is_mine,list.posts[0].username,typeof list.posts[0].editable_until],[true,null,'string'])
  await guest('/me/anonymous','GET',undefined,401)
  assert.deepEqual((await bob.as('/me/anonymous')).posts,[])
  for(const who of [ann.as,bob.as,guest]){
    const page=await who('/users/'+ann.name)
    assert.deepEqual([page.posts.map(p=>p.id),page.user.post_count],[[named],1])
  }
  // Trying again after a lost answer finds it. Changing the choice meanwhile is answered honestly.
  assert.equal((await ann.as('/posts','POST',{...send,submission_id,anonymous:true},200)).id,id)
  const refused=await ann.as('/posts','POST',{...send,submission_id},409)
  assert.deepEqual([refused.code,refused.latest],['published_as',{id,anonymous:true,same_words:true,allows_sharing:false}])
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM posts WHERE user_id=$1',[ann.id])).rows[0].n,2)
  // Editing keeps it anonymous, and nothing in an edit can change that, either way.
  const next=typed(t+' quieter'+words)
  await bob.as('/posts/'+id,'PATCH',next,404);await bob.as('/posts/'+id,'DELETE',undefined,404)
  await ann.as('/posts/'+id,'PATCH',{...next,anonymous:false,is_anonymous:false});await ann.as('/posts/'+named,'PATCH',{...typed(t+' louder'+words),anonymous:true,is_anonymous:true})
  assert.deepEqual([(await guest('/posts/'+id)).username,(await guest('/posts/'+named)).username],[null,ann.name])
  await ann.as('/posts/'+id+'/pin','POST',undefined,404)
  // Stories from before this are unchanged, and nobody can take the word as a username.
  assert.equal((await guest('/posts/'+await story(bob,t+' old'+words))).is_anonymous,false)
  await guest('/auth/signup','POST',{email:t+'x@example.invalid',username:'Anonymous',display_name:'x',password:'long enough',confirm_password:'long enough'},400)
  await ann.as('/posts/'+id,'DELETE',undefined,204)
  await guest('/posts/'+id,'GET',undefined,404)
  // Deleting the account takes anonymous stories and comments along.
  const last=(await ann.as('/posts','POST',{...typed(t+' last'+words),anonymous:true},201)).id
  await pool.query('DELETE FROM users WHERE id=$1',[ann.id])
  await guest('/posts/'+last,'GET',undefined,404)
}))

test('permission to share is private, can be taken back, and never adds a name',()=>setup(async({pool,t,add,guest})=>{
  const ann=await add('ann'),bob=await add('bob'),chief=await boss(pool,add)
  const send=(name,more)=>ann.as('/posts','POST',{...typed(t+name+words),...more},201).then(p=>p.id)
  const plain=await send(' plain'),named=await send(' named',{allow_sharing:true}),hidden=await send(' hidden',{allow_sharing:true,anonymous:true})
  assert.deepEqual([(await ann.as('/posts/'+plain)).allows_sharing,(await ann.as('/posts/'+named)).allows_sharing],[false,true])
  for(const who of [guest,bob.as,chief.as])assert.equal((await who('/posts/'+named)).allows_sharing,null)
  await bob.as('/admin/shareable','GET',undefined,403);await guest('/admin/shareable','GET',undefined,401)
  const list=async(state='allowed')=>(await chief.as('/admin/shareable?state='+state)).stories.filter(s=>s.body.startsWith(t))
  assert.deepEqual((await list()).map(s=>[s.id,s.credit]),[[hidden,'Anonymous'],[named,ann.name+' (@'+ann.name+')']])
  await bob.as('/posts/'+named+'/sharing','DELETE',undefined,404);await bob.as('/posts/'+plain+'/sharing','POST',undefined,404)
  await pool.query("UPDATE posts SET created_at=now()-interval '3 days' WHERE id=ANY($1::uuid[])",[[plain,named]])
  assert.deepEqual(await ann.as('/posts/'+named+'/sharing','DELETE'),{allows_sharing:false})
  assert.deepEqual(await ann.as('/posts/'+plain+'/sharing','POST'),{allows_sharing:true})
  assert.deepEqual((await list()).map(s=>s.id),[plain,hidden]);assert.deepEqual((await list('stopped')).map(s=>s.id),[named])
  // Taking it back twice keeps the first date. Stopping something never allowed changes nothing.
  const [{share_ended_at}]=await list('stopped');await ann.as('/posts/'+named+'/sharing','DELETE')
  assert.equal((await list('stopped'))[0].share_ended_at,share_ended_at)
  // A retry can take the permission back but not give it.
  const submission_id=randomUUID(),once=typed(t+' once'+words)
  const {id}=await ann.as('/posts','POST',{...once,submission_id,allow_sharing:true},201)
  await ann.as('/posts','POST',{...once,submission_id},200);await ann.as('/posts','POST',{...once,submission_id,allow_sharing:true},200)
  assert.equal((await ann.as('/posts/'+id)).allows_sharing,false)
  await ann.as('/posts/'+hidden,'DELETE',undefined,204)
  assert.deepEqual((await list()).map(s=>s.id),[plain])
}))

test('an administrator learns who wrote it only with a reason, and that is written down',()=>setup(async({pool,t,add,guest})=>{
  const ann=await add('ann'),bob=await add('bob'),chief=await boss(pool,add)
  const {id}=await ann.as('/posts','POST',{...typed(t+' hidden'+words),anonymous:true},201)
  const named=(await ann.as('/posts','POST',typed(t+' named'+words),201)).id
  const own=await ann.as('/posts/'+id+'/comments','POST',{body:t+' author speaking'},201)
  await bob.as('/reports','POST',{kind:'post',id,reason:'privacy'},204)
  const report=async status=>(await chief.as('/admin/reports?status='+status)).reports.find(r=>r.post_id===id)
  const row=await report('pending')
  assert.deepEqual([row.anonymous,row.user_id,row.username,row.joined_at,row.suspended,row.is_admin,row.post_count,row.report_count,row.action_count],[true,null,null,null,null,null,null,null,null])
  const who='/admin/stories/'+id+'/writer'
  await guest(who,'POST',{reason:'curious'},401);await bob.as(who,'POST',{reason:'curious'},403)
  await chief.as(who,'POST',{},400);await chief.as(who,'POST',{reason:'x'},400);await chief.as('/admin/stories/'+named+'/writer','POST',{reason:'checking'},404)
  await chief.as('/admin/reports/'+row.id+'/status','POST',{status:'reviewing'},204)
  await chief.as('/admin/posts/'+id+'/hidden','POST',{reason:'names a school'},204)
  assert.equal((await chief.as('/admin/hidden')).stories.find(s=>s.id===id).username,null)
  // It also works while the story is hidden.
  assert.equal((await chief.as(who,'POST',{reason:'serious threat reported'})).username,ann.name)
  await chief.as('/admin/posts/'+id+'/hidden','DELETE',{reason:'checked, fine'},204)
  await chief.as('/posts/'+id+'/comments/'+own.id,'DELETE',{reason:'off topic'},204)
  await chief.as('/posts/'+id,'DELETE',{reason:'asked to remove'},204)
  const log=(await chief.as('/admin/history')).actions.filter(a=>[id,row.id,own.id].includes(a.target_id))
  assert.deepEqual(log.map(a=>[a.action,a.target_name]).reverse(),[['report_reviewing','Anonymous'],['hide_story','Anonymous'],['see_writer','Anonymous'],['restore_story','Anonymous'],['delete_comment','Anonymous'],['delete_story','Anonymous']])
  assert.ok(!JSON.stringify(log).includes(ann.name))
  await pool.query('DELETE FROM moderation_log WHERE admin_id=$1',[chief.id])
}))

test('a draft remembers both choices',()=>setup(async({add})=>{
  const ann=await add('ann'),clock={a:1}
  const draft={body:'a start',used_voice:false,keystroke_log:[[0,'c']],did:'d1',clock,picked:{anonymous:['yes',5],sharing:['yes',6]},others:[{body:'another',used_voice:false,keystroke_log:[],tags:[],anonymous:'yes',ticks:{a:2,b:1},undone:{b:1}}],ticks:{a:2,b:1},undone:{a:1}}
  await ann.as('/me/draft','PUT',{base:0,draft})
  const saved=(await ann.as('/me/draft')).draft
  assert.deepEqual([saved.picked,saved.others[0].anonymous],[draft.picked,'yes'])
  // Every tick and what was undone on each text, or another device could bring a name back.
  assert.deepEqual([saved.ticks,saved.undone,saved.others[0].ticks,saved.others[0].undone],[{a:2,b:1},{a:1},{a:2,b:1},{b:1}])
  // Pages opened before an update send a third number.
  const {revision}=await ann.as('/me/draft'),picked={...draft.picked,anonymous:[null,9,5]}
  await ann.as('/me/draft','PUT',{base:revision,draft:{...draft,picked}});assert.deepEqual((await ann.as('/me/draft')).draft.picked,picked)
}))
