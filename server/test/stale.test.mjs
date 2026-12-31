import {test} from 'node:test'
import assert from 'node:assert/strict'
import bcrypt from 'bcrypt'
import {randomUUID} from 'node:crypto'
import {admin,agent,setup} from './support.mjs'

// What happens when a page that was opened a while ago acts on something that changed since.
const words=' I kept the ticket in my wallet for nine years, until the ink was gone and only the paper was left.'
const api='http://127.0.0.1:'+(process.env.PORT||4000)
const ask=async(who,path,{method='GET',payload,member}={})=>{
  const r=await fetch(api+path,{method,headers:{cookie:who.cookie,'content-type':'application/json','x-scarr-visitor':'10.8.'+[...crypto.getRandomValues(new Uint8Array(2))].join('.'),...(member?{'x-scarr-member':member}:{})},body:JSON.stringify(payload)})
  const data=r.status===204?null:await r.json()
  return {status:r.status,data,text:JSON.stringify(data)}
}
const boss=async(pool,add)=>{await pool.query('DELETE FROM users WHERE email_key=longhand_email_key($1)',[admin()]);return add('boss',admin())}

test('a tab opened for one member never reads the private pages of another',()=>setup(async({pool,add,story})=>{
  const ann=await add('ann'),bob=await add('bob'),id=await story(bob,'mine'+words)
  await pool.query("UPDATE users SET headline='bob only',about='private to bob' WHERE id=$1",[bob.id])
  const paths=['/me/export','/me/settings','/me/draft','/me/blocks','/me/bookmarks','/me/notifications','/me/notifications/unread','/me/replies','/me/insights','/me/anonymous','/posts?sort=following','/posts/'+id]
  for(const [old,now] of [[ann,bob],[bob,ann]])for(const path of paths){
    const r=await ask(now,path,{member:old.id})
    assert.deepEqual([r.status,r.data.code],[409,'other_account'],path);assert.ok(!r.text.includes(now.name))
    // After a reload the page belongs to whoever is signed in.
    assert.equal((await ask(now,path,{member:now.id})).status,200,path);assert.equal((await ask(now,path)).status,200,path)
  }
  assert.equal((await ask(bob,'/auth/me',{member:ann.id})).data.user.username,bob.name)
  assert.match((await ask(bob,'/me/export',{member:bob.id})).text,/bob only/)
}))

test('an account can be kept until its last moment, and not after it',()=>setup(async({pool,t,add,story,guest})=>{
  const hash=await bcrypt.hash('correct horse',4)
  const leave=async name=>{
    const email=t+name+'@example.invalid',who=await add(name,email,hash);await story(who,name+words)
    await who.as('/me','DELETE',{username:who.name,password:'correct horse',when:'later'},200)
    return {who,login:(status=202)=>agent()('/auth/login','POST',{email,password:'correct horse'},status),
      due:when=>pool.query(`UPDATE users SET delete_after=clock_timestamp()+$2::interval WHERE id=$1`,[who.id,when]),
      left:async()=>(await pool.query('SELECT 1 FROM users WHERE id=$1',[who.id])).rowCount}
  }
  const early=await leave('early');await early.due('3 seconds')
  const {leaving}=await early.login()
  assert.equal((await guest('/auth/keep','POST',{keep:leaving.keep})).user.username,early.who.name)
  // The dialog was opened in time, but they decided too late.
  const late=await leave('late');await late.due('1 second');const asked=await late.login()
  await new Promise(r=>setTimeout(r,1100))
  assert.equal((await guest('/auth/keep','POST',{keep:asked.leaving.keep},410)).code,'account_deleted')
  assert.equal(await late.left(),0,'and the account is gone, without waiting for the hourly check')
  // Signing in after the day has passed offers nothing any more.
  const over=await leave('over');await over.due('0 seconds')
  assert.equal((await over.login(410)).code,'account_deleted');assert.equal(await over.left(),0)
  await over.login(404)
  // Deciding at the very moment ends one way or the other, never halfway.
  for(let i=0;i<5;i++){
    const last=await leave('last'+i);await last.due('400 milliseconds');const {leaving:l}=await last.login()
    await new Promise(r=>setTimeout(r,385+i*6))
    const r=await ask({cookie:''},'/auth/keep',{method:'POST',payload:{keep:l.keep}})
    assert.ok([200,410].includes(r.status),String(r.status))
    const {rows}=await pool.query('SELECT delete_after,(SELECT count(*)::int FROM posts WHERE user_id=u.id AND deleted_at IS NULL) AS posts FROM users u WHERE id=$1',[last.who.id])
    assert.deepEqual(rows,r.status===200?[{delete_after:null,posts:1}]:[])
  }
}))

test('a decision closes only the reports the administrator had in front of them',()=>setup(async({pool,add,story})=>{
  const chief=await boss(pool,add),ann=await add('ann'),people=await Promise.all(['bob','cat','dan'].map(n=>add(n))),[bob,cat,dan]=people
  const id=await story(ann,'reported'+words),report=(who,details)=>who.as('/reports','POST',{kind:'post',id,reason:'privacy',details},204)
  const list=async status=>(await chief.as('/admin/reports?q=reported&status='+status)).reports.filter(r=>r.post_id===id)
  const state=async()=>Object.fromEntries((await pool.query("SELECT u.username,CASE WHEN resolved_at IS NOT NULL THEN outcome WHEN reviewing_at IS NOT NULL THEN 'reviewing' ELSE 'pending' END AS s FROM reports r JOIN users u ON u.id=r.reporter_id WHERE post_id=$1",[id])).rows.map(r=>[r.username.replace(/^s.{8}/,''),r.s]))
  await report(bob,'one');await report(cat,'two')
  const [first,second]=await list('pending'),as_of=new Date(Date.now()+5000).toISOString(),seen=l=>l.map(r=>({id:r.id,status:r.status}))
  await chief.as('/admin/reports/'+first.id+'/status','POST',{status:'reviewing',seen:seen([first]),as_of},204)
  assert.deepEqual(await state(),{bob:'reviewing',cat:'pending'})
  // Looking at the ones under review says nothing about one that waits in another list.
  await chief.as('/admin/reports/'+first.id+'/status','POST',{status:'dismissed',reason:'nothing wrong here',seen:seen(await list('reviewing')),as_of},204)
  assert.deepEqual(await state(),{bob:'dismissed',cat:'pending'})
  // A page from before this sends no list, so only the report that was clicked changes.
  await report(dan,'three');await chief.as('/admin/reports/'+second.id+'/status','POST',{status:'dismissed',reason:'nothing wrong here',as_of},204)
  assert.deepEqual(await state(),{bob:'dismissed',cat:'dismissed',dan:'pending'})
  // Several seen together close together, and the history names each of them.
  await report(bob,'four');const both=await list('pending');assert.equal(both.length,2)
  const other=await story(ann,'another'+words);await cat.as('/reports','POST',{kind:'post',id:other,reason:'spam'},204)
  const strange=(await pool.query('SELECT id FROM reports WHERE post_id=$1',[other])).rows[0].id
  assert.equal((await ask(chief,'/admin/reports/'+both[0].id+'/status',{method:'POST',payload:{status:'resolved',reason:'dealt with it',seen:[...seen(both),{id:strange,status:'pending'}]}})).status,409)
  // One of them moved on meanwhile, so the administrator has to look again.
  await chief.as('/admin/reports/'+both[1].id+'/status','POST',{status:'reviewing',seen:seen([both[1]])},204)
  assert.equal((await ask(chief,'/admin/reports/'+both[0].id+'/status',{method:'POST',payload:{status:'resolved',reason:'dealt with it',seen:seen(both)}})).data.code,'already_done')
  const now=[...await list('pending'),...await list('reviewing')]
  const race=await Promise.all([1,2].map(()=>ask(chief,'/admin/reports/'+now[0].id+'/status',{method:'POST',payload:{status:'resolved',reason:'dealt with it',seen:seen(now)}})))
  assert.deepEqual(race.map(r=>r.status).sort(),[204,409])
  const [entry]=(await chief.as('/admin/history?q=dealt')).actions
  assert.deepEqual(entry.previous.reports.map(r=>r.id).sort(),now.map(r=>r.id).sort())
}))

test('saving a profile changes only what was changed, and never overwrites a newer choice unseen',()=>setup(async({pool,add,guest})=>{
  const ann=await add('ann'),look=async()=>(await guest('/users/'+ann.name)).user
  await ann.as('/me/profile','PATCH',{headline:'old line',about:'old about',location:'Guntur',writer:{work:'Tester',topics:['tea'],links:[]}})
  // Two pages opened at the same time change different things.
  await ann.as('/me/profile','PATCH',{headline:'new line',writer:{work:'Baker'},was:{headline:'old line',writer:{work:'Tester'}}})
  await ann.as('/me/profile','PATCH',{about:'new about',writer:{topics:['tea','trains'],links:[{label:'Blog',url:'https://example.com/'}]},was:{about:'old about',writer:{topics:['tea'],links:[]}}})
  let p=await look()
  assert.deepEqual([p.headline,p.about,p.location,p.display_name,p.writer.work,p.writer.topics,p.writer.links.length],['new line','new about','Guntur',ann.name,'Baker',['tea','trains'],1])
  // The same field changed twice: nothing is saved, not even the rest of that form.
  const r=await ask(ann,'/me/profile',{method:'PATCH',payload:{headline:'mine',location:'Nellore',writer:{work:'Cook'},was:{headline:'old line',location:'Guntur',writer:{work:'Tester'}}}})
  assert.deepEqual([r.status,r.data.code,r.data.latest],[409,'profile_changed',{headline:'new line',writer:{work:'Baker'}}])
  p=await look();assert.deepEqual([p.headline,p.location],['new line','Guntur'])
  // After looking at it, they may still choose their own. A repeated save is no conflict.
  for(let i=0;i<2;i++)await ann.as('/me/profile','PATCH',{headline:'mine',was:{headline:'new line'}})
  assert.equal((await look()).headline,'mine')
  const jpeg=Buffer.from([255,216,0,0,255,217]).toString('base64')
  await ann.as('/me/profile','PATCH',{photo:jpeg,was:{photo:null}});const version=(await look()).avatar_version;assert.ok(version)
  assert.deepEqual((await ask(ann,'/me/profile',{method:'PATCH',payload:{photo:jpeg,was:{photo:null}}})).data.latest,{photo:version})
  // Many saves at once wait for each other. Every one of these fields is kept.
  const fields={headline:'a',about:'b',location:'c',website:'https://example.com/d',theme:'ocean',display_name:'E'}
  const all=await Promise.all(Object.entries(fields).map(([key,value])=>ask(ann,'/me/profile',{method:'PATCH',payload:{[key]:value}})))
  assert.ok(all.every(r=>r.status===200),all.map(r=>r.status).join());p=await look()
  for(const [key,value] of Object.entries(fields))assert.equal(p[key],value)
}))

test('the downloaded data has the words of a draft, but not how they were typed',()=>setup(async({add})=>{
  const ann=await add('ann'),part={body:'half a story',tags:['travel'],keystroke_log:[[0,'c'],[150,'b']],used_voice:true,voice_log:[[900,3]],did:'d1',at:5}
  await ann.as('/me/draft','PUT',{base:0,draft:{...part,last:7,clock:{a:1},tagged:{travel:[1,3]},picked:{type:['memory',4],anonymous:['yes',5]},others:[{...part,body:'the other half',type:'failure'}]}})
  const {draft}=await ann.as('/me/export'),raw=JSON.stringify({...draft,updated_at:null})
  assert.deepEqual([draft.body,draft.tags,draft.experience_type,draft.anonymous,draft.allow_sharing,draft.dictated],['half a story',['travel'],'memory',true,false,true])
  assert.deepEqual(draft.other_versions.map(v=>[v.body,v.experience_type]),[['the other half','failure']])
  assert.doesNotMatch(raw,/keystroke|voice_log|clock|tagged|"did"|900|150/)
}))

test('a draft discarded long ago does not return from a device that was offline',()=>setup(async({add})=>{
  for(const later of [19,20,21,45]){
    const ann=await add('ann'+later),old={id:'s-old',did:'old',clock:{a:2},tagged:{},picked:{},at:1}
    const draft=(clock,body='thrown away')=>({body,tags:[],keystroke_log:[],used_voice:false,did:'old',last:1,clock,tagged:{},picked:{},others:[]})
    let {revision}=await ann.as('/me/draft','PUT',{base:0,draft:draft({a:2})})
    await ann.as('/me/draft/discard','POST',old,204)
    for(let i=0;i<later;i++)await ann.as('/me/draft/discard','POST',{...old,id:'s'+i,did:'n'+i,clock:{b:i+1},at:i+2},204)
    const now=await ann.as('/me/draft?did=old')
    assert.ok(now.ended.some(e=>e.did==='old'),later+' later')
    // A page that did not ask is told when it tries to bring the draft back.
    const r=await ask(ann,'/me/draft',{method:'PUT',payload:{base:now.revision,draft:draft({a:2})}})
    assert.equal(r.status,409);assert.ok(r.data.latest.ended.some(e=>e.did==='old'))
    assert.equal((await ann.as('/me/draft')).draft,null)
    // Words written there after it was discarded are newer, and are kept.
    await ann.as('/me/draft','PUT',{base:now.revision,draft:draft({a:2,c:1},'thrown away, then changed')})
    assert.equal((await ann.as('/me/draft')).draft.body,'thrown away, then changed')
  }
}))

test('every page of a conversation opened from a link has each comment once',()=>setup(async({pool,add,story})=>{
  const ann=await add('ann'),id=await story(ann,'talk'+words),all=[]
  for(let i=0;i<34;i++)all.push((await pool.query("INSERT INTO comments(post_id,user_id,body,created_at) VALUES($1,$2,$3,now()-$4*interval '1 minute') RETURNING id",[id,ann.id,'c'+i,i])).rows[0].id)
  for(const focus of [all[0],all[9],all[10],all[21],all[33]]){
    const got=[];let cursor='',pages=0
    do{
      const page=await ann.as('/posts/'+id+'/comments?'+new URLSearchParams(cursor?{cursor}:{focus}))
      got.push(...page.comments.map(c=>c.id));cursor=page.next_cursor;pages++
    }while(cursor && pages<9)
    assert.equal(got[0],focus);assert.equal(got.length,34,'from '+all.indexOf(focus));assert.deepEqual([...new Set(got)].sort(),[...all].sort())
  }
}))

test('every word of a long search counts',()=>setup(async({t,add,story,guest})=>{
  const ann=await add('ann'),list=['one','two','three','four','five','six','seven','eight','nine'].map(w=>w+t)
  const whole=await story(ann,list.join(' ')+words);await story(ann,list.slice(0,8).join(' ')+words)
  const q=['one','two','three','four','five','six','seven','eight'].map(w=>w[0]+w.slice(1))
  const found=await guest('/search?'+new URLSearchParams({q:t+' '+q.join(' ')+' nine'+t}))
  assert.deepEqual(found.stories.map(s=>s.id),[whole])
}))

test('a story is not skipped when likes or follows change between pages',()=>setup(async({pool,t,add,story})=>{
  const ann=await add('ann'),cat=await add('cat'),fans=await Promise.all(Array.from({length:4},(_,i)=>add('f'+i))),ids=[]
  for(let i=0;i<20;i++){const id=await story(i===19?cat:ann,t+' '+i+words);ids.push(id);await pool.query("UPDATE posts SET created_at=now()-$2*interval '1 minute' WHERE id=$1",[id,i])
    await pool.query("INSERT INTO likes(post_id,user_id,created_at) SELECT $1,id,now()-interval '1 hour' FROM users WHERE id=ANY($2::uuid[])",[id,i<9?[fans[0].id]:[]])}
  for(const sort of ['top','for-you']){
    const viewer=await add('v'+sort.replace('-','')),got=[];let cursor='',n=0
    do{
      const page=await viewer.as('/posts?'+new URLSearchParams({q:t,sort,...(cursor?{cursor}:{})}));got.push(...page.posts.map(p=>p.id));cursor=page.next_cursor
      // Something further down becomes popular, or its writer is followed, while the reader reads.
      if(!n++){for(const f of fans)await f.as('/posts/'+ids[19]+'/like','POST');await viewer.as('/users/'+cat.name+'/follow','POST');for(const f of fans)await f.as('/accounts/'+cat.id+'/appreciation','POST')}
    }while(cursor && n<9)
    for(const id of ids)assert.ok(got.includes(id),sort+' skipped '+ids.indexOf(id))
    await pool.query('DELETE FROM likes WHERE post_id=$1',[ids[19]]);await pool.query('DELETE FROM appreciations WHERE recipient_id=$1',[cat.id])
  }
}))

test('an edit that leaves the tags out keeps a mix from before, and never makes a new one',()=>setup(async({pool,add,story})=>{
  const ann=await add('ann'),text='tagged'+words,id=await story(ann,text)
  const mix=['technical','career','education'];await pool.query('UPDATE posts SET tags=$2 WHERE id=$1',[id,mix])
  const edit=(more,status)=>ann.as('/posts/'+id,'PATCH',{body:text+'!',keystroke_log:[[900,'c']],...more},status)
  assert.deepEqual((await edit({})).tags,mix)
  await edit({tags:mix},400);assert.deepEqual((await ann.as('/posts/'+id)).tags,mix)
  assert.deepEqual((await edit({tags:['technical']})).tags,['technical'])
  assert.deepEqual((await edit({tags:[]})).tags,[])
}))
