import {test} from 'node:test'
import assert from 'node:assert/strict'
import {admin,setup} from './support.mjs'

const words=' I missed the last bus on my first day and walked home in the rain, laughing at myself the whole way.'
async function boss(pool,add){
  await pool.query('DELETE FROM users WHERE email_key=longhand_email_key($1)',[admin()])
  return add('boss',admin())
}
const typed=body=>({body,used_voice:false,keystroke_log:[...body].map((c,i)=>[i?120+i%90:0,'c'])})
/** Everything the archive lists, following it page by page. */
async function archive(ask,query=''){
  const pages=[]
  for(let page=1;page<500;page++){
    const r=await ask('/stories?page='+page+query)
    pages.push(r.stories.map(s=>s.id))
    if(!r.more){await ask('/stories?page='+(page+1)+query,'GET',undefined,404);return pages}
  }
  throw Error('the archive does not end')
}
async function sitemap(ask){
  const first=await ask('/public-pages'),out={posts:[],people:[]}
  for(const kind of ['posts','people'])for(const file of first.files[kind]){
    const part=(await ask('/public-pages?file='+file))[kind]
    assert.ok(part.length>0 && part.length<=10000,kind+' file '+file+' has '+part.length)
    out[kind].push(...part)
  }
  for(const kind of ['posts','people'])assert.equal(new Set(out[kind]).size,out[kind].length,'an address is listed twice')
  return {...out,files:first.files}
}

test('25 stories fill pages of 8, 8, 8 and 1, in a fixed order, also when they share a moment',()=>setup(async({pool,t,add,story,guest})=>{
  const kim=await add('kim'),ann=await add('ann'),ids=[]
  for(let i=0;i<25;i++)ids.push(await story(i%2?kim:ann,t+' number '+i+words,'arts-'+t))
  // Nobody can choose this tag, so other tests stay out of the way. The API only takes real ones.
  await pool.query("UPDATE posts SET tags='{creative}',created_at='2001-01-01' WHERE tags=ARRAY['arts-'||$1]",[t])
  await pool.query("UPDATE posts SET is_anonymous=true WHERE id=ANY($1::uuid[])",[[ids[3],ids[4]]])
  const mine=pages=>pages.flat().filter(id=>ids.includes(id))
  const once=await archive(guest,'&tag=creative'),again=await archive(guest,'&tag=creative')
  assert.deepEqual(mine(once),[...ids].sort().reverse());assert.deepEqual(mine(again),mine(once))
  if(once.flat().length===25)assert.deepEqual(once.map(p=>p.length),[8,8,8,1])
  // A removed story leaves no gap, and a last page that is emptied goes away.
  await pool.query('UPDATE posts SET deleted_at=now() WHERE id=$1',[ids[7]])
  const fewer=await archive(guest,'&tag=creative')
  assert.equal(fewer.flat().length,once.flat().length-1);assert.equal(fewer.length,Math.ceil((once.flat().length-1)/8))
  for(const page of ['0','-1','1.5','2x','01','9999999','','%20'])await guest('/stories?page='+page,'GET',undefined,400)
  await guest('/stories?page=1&page=2','GET',undefined,400);await guest('/stories?tag=nothing','GET',undefined,400)

  // Blocking shortens a member's own page. It moves nothing to another page, for them or anyone else.
  await ann.as('/users/'+kim.name+'/block','POST',undefined,200).catch(()=>pool.query('INSERT INTO blocks(blocker_id,blocked_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[ann.id,kim.id]))
  const theirs=await archive(ann.as,'&tag=creative'),all=await archive(guest,'&tag=creative')
  assert.equal(theirs.length,all.length)
  theirs.forEach((page,i)=>assert.deepEqual(page,all[i].filter(id=>page.includes(id))))
  assert.ok(theirs.flat().includes(ids[3]),'an anonymous story that disappears would tell whose it is')
  assert.ok(!theirs.flat().includes(ids[5]))

  // A story an editor puts first is not repeated, and only counts while it belongs.
  const first=[ids[0],ids[7]].join()
  const page=await guest('/stories?tag=creative&first='+first)
  assert.deepEqual(page.first.map(s=>s.id),[ids[0]])
  assert.ok(!(await archive(guest,'&tag=creative&first='+first)).flat().includes(ids[0]))
  assert.deepEqual((await guest('/stories?tag=creative&page=2&first='+first)).first,[])
}))

test('one answer for guests, members and administrators decides what search engines are offered',()=>setup(async({pool,t,add,story,guest})=>{
  const kim=await add('kim'),ann=await add('ann'),chief=await boss(pool,add)
  const named=await story(kim,t+' named'+words,'career')
  const hidden=(await kim.as('/posts','POST',{...typed(t+' hidden'+words),anonymous:true,allow_sharing:true,tags:['career']},201)).id
  const only=(await ann.as('/posts','POST',{...typed(t+' only one'+words),anonymous:true},201)).id
  const look=async()=>{
    const maps=await Promise.all([guest,kim.as,chief.as].map(sitemap))
    assert.deepEqual(maps[1].posts.filter(x=>[named,hidden,only].includes(x)),maps[0].posts.filter(x=>[named,hidden,only].includes(x)))
    const listed=(await archive(guest)).flat(),state={}
    for(const [name,id] of Object.entries({named,hidden,only})){
      const r=await guest('/posts/'+id).catch(()=>null)
      // The page, the sitemap and the archive never disagree.
      for(const map of maps)assert.equal(map.posts.includes(id),!!r?.findable,name)
      assert.equal(listed.includes(id),!!r?.findable,name)
      if(r)for(const who of [kim.as,ann.as,chief.as])assert.equal((await who('/posts/'+id)).findable,r.findable)
      state[name]=r?r.findable:null
    }
    for(const p of [kim,ann]){
      const r=await guest('/users/'+p.name).catch(()=>null)
      for(const map of maps)assert.equal(map.people.includes(p.name),!!r?.user.findable)
      state[p.name.slice(t.length)]=r?r.user.findable:null
    }
    return state
  }
  assert.deepEqual(await look(),{named:true,hidden:true,only:true,kim:true,ann:false})
  const counts=async()=>(await guest('/topics')).topics.career
  const before=await counts()

  // Suspending somebody says nothing about a story that does not carry their name.
  await chief.as('/admin/users/'+kim.id+'/suspension','POST',{reason:'testing'},204)
  assert.deepEqual(await look(),{named:false,hidden:true,only:true,kim:false,ann:false})
  assert.deepEqual([(await counts()).stories,(await counts()).writers],[before.stories-1,before.writers-1])
  await chief.as('/admin/users/'+kim.id+'/suspension','DELETE',{reason:'testing'},204)
  assert.deepEqual(await look(),{named:true,hidden:true,only:true,kim:true,ann:false})
  // The last story with a name goes and comes back, and the writer's page with it.
  await chief.as('/admin/posts/'+named+'/hidden','POST',{reason:'testing'},204)
  assert.deepEqual(await look(),{named:null,hidden:true,only:true,kim:false,ann:false})
  await chief.as('/admin/posts/'+named+'/hidden','DELETE',{reason:'testing'},204)
  assert.deepEqual(await look(),{named:true,hidden:true,only:true,kim:true,ann:false})
  await pool.query('UPDATE users SET needs_username=true WHERE id=$1',[kim.id])
  assert.equal((await guest('/users/'+kim.name)).user.findable,false)
  await pool.query('UPDATE users SET needs_username=false WHERE id=$1',[kim.id])
  await pool.query('UPDATE posts SET deleted_at=now() WHERE id=$1',[named])
  assert.deepEqual(await look(),{named:null,hidden:true,only:true,kim:false,ann:false})
}))

test('the archive and the topics never name an anonymous writer',()=>setup(async({t,add,story,guest})=>{
  const kim=await add('kim')
  await story(kim,t+' named'+words,'travel')
  const hidden=(await kim.as('/posts','POST',{...typed(t+' hidden'+words),anonymous:true,tags:['travel']},201)).id
  const before=(await guest('/topics')).topics.travel
  const found=(await guest('/stories?tag=travel')).stories.find(s=>s.id===hidden)
  assert.deepEqual(Object.keys(found).sort(),['display_name','excerpt','experience_type','id','is_anonymous','tags','username'])
  assert.deepEqual([found.username,found.display_name,found.is_anonymous],[null,null,true])
  // One more anonymous story adds a story and never a writer.
  await kim.as('/posts','POST',{...typed(t+' hidden two'+words),anonymous:true,tags:['travel']},201)
  assert.deepEqual((await guest('/topics')).topics.travel,{stories:before.stories+1,writers:before.writers})
}))

test('sitemap files hold every address once around the old limits, and removing one moves no other',()=>setup(async({pool,t,add,guest})=>{
  const kim=await add('kim')
  const count=async()=>(await pool.query(`SELECT (SELECT count(*)::int FROM posts p JOIN users u ON u.id=p.user_id WHERE p.deleted_at IS NULL AND (p.is_anonymous OR (u.suspended_at IS NULL AND NOT u.needs_username AND u.delete_after IS NULL))) AS posts,
    (SELECT count(DISTINCT u.id)::int FROM posts p JOIN users u ON u.id=p.user_id WHERE p.deleted_at IS NULL AND NOT p.is_anonymous AND u.suspended_at IS NULL AND NOT u.needs_username AND u.delete_after IS NULL) AS people`)).rows[0]
  const fill=(n,time)=>pool.query(`INSERT INTO posts(user_id,body,char_count,score,score_breakdown,keystroke_log,created_at)
    SELECT $1,$2||n,char_length($2||n),0,'{}','[]',$4::timestamptz+(n/2)*interval '1 second' FROM generate_series(1,$3::int) n`,[kim.id,t+' filler'+words,n,time])
  const people=n=>pool.query(`WITH made AS (INSERT INTO users(username,email,password_hash,display_name,email_verified_at)
      SELECT 'zz'||left(md5($1||n),20),$1||'many'||n||'@example.invalid','test','Same Name',now() FROM generate_series(1,$2::int) n RETURNING id)
    INSERT INTO posts(user_id,body,char_count,score,score_breakdown,keystroke_log) SELECT id,$3,char_length($3),0,'{}','[]' FROM made`,[t,n,t+' one each'+words])
  try{
    const start=await count()
    await people(8999-start.people)
    for(const want of [8999,9000,9001]){
      if(want>8999)await pool.query(`WITH made AS (INSERT INTO users(username,email,password_hash,email_verified_at) VALUES('zzz'||left(md5($1),18),$1||'many@example.invalid','test',now()) RETURNING id)
        INSERT INTO posts(user_id,body,char_count,score,score_breakdown,keystroke_log) SELECT id,$2,char_length($2),0,'{}','[]' FROM made`,[t+want,t+words])
      const map=await sitemap(guest);assert.equal(map.people.length,want);assert.deepEqual(await count(),{posts:map.posts.length,people:want})
    }
    await fill(39999-(await count()).posts,'2002-01-01')
    for(const want of [39999,40000,40001]){
      if(want>39999)await fill(1,'2030-01-0'+(want-39999))
      const map=await sitemap(guest)
      assert.equal(map.posts.length,want);assert.ok(map.files.posts.length>=4)
    }
    // The newest and the oldest are both there, and so is every other one after one is removed.
    const {rows:[ends]}=await pool.query('SELECT (SELECT id FROM posts WHERE user_id=$1 ORDER BY created_at,id LIMIT 1) AS oldest,(SELECT id FROM posts WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1) AS newest',[kim.id])
    const files=async()=>{const {files}=await guest('/public-pages'),out=[];for(const f of files.posts)out.push((await guest('/public-pages?file='+f)).posts);return out}
    const before=await files()
    assert.ok(before.flat().includes(ends.oldest) && before.flat().includes(ends.newest))
    await pool.query('UPDATE posts SET deleted_at=now() WHERE id=$1',[ends.oldest])
    const after=await files()
    assert.deepEqual(after,before.map(f=>f.filter(id=>id!==ends.oldest)))
    const last=Math.max(...(await guest('/public-pages')).files.posts)
    assert.deepEqual((await guest('/public-pages?file='+(last+1))).posts,[])
  }finally{await pool.query("DELETE FROM users WHERE email LIKE $1||'%many%@example.invalid'",[t])}
}))

test('copied text and repeated links are listed for a person to judge, and nothing is hidden by itself',()=>setup(async({pool,t,add,story,guest})=>{
  const kim=await add('kim'),ann=await add('ann'),lee=await add('lee'),chief=await boss(pool,add)
  const review=async()=>(await chief.as('/admin/review')).items.filter(i=>[kim,ann,lee].some(p=>p.id===i.id || p.name===i.username) || i.excerpt?.toLowerCase().includes(t))
  const own=await story(kim,t+' plain'+words+' Nobody else tells it like this, because it only happened to me and my brother.')
  const telugu=await story(ann,t+' మొదటి రోజు నేను బస్సు మిస్ అయ్యాను, వర్షంలో నడిచి ఇంటికి వెళ్ళాను, దారంతా నవ్వుకుంటూనే ఉన్నాను.')
  await story(lee,t+' ఉద్యోగంలో చేరిన వారం తర్వాత నేను ఒక పెద్ద తప్పు చేశాను, కానీ నా స్నేహితులు నాకు సహాయం చేశారు.')
  assert.deepEqual(await review(),[])
  const text=t+' Earn from home today'+words+words
  const a=await story(kim,text),b=(await ann.as('/posts','POST',{...typed(text.toUpperCase()+' !!'),anonymous:true},201)).id
  for(const p of [kim,ann,lee])await story(p,p.name+words+' Read more at shop-'+t+'.com and tell me.')
  for(const p of [kim,ann,lee])await pool.query("UPDATE users SET website=$2,about=$3 WHERE id=$1",[p.id,'https://www.deals-'+t+'.shop/'+p.name,p===lee?'I write about my garden.':'I help people earn more money from home, ask me how today.'])
  const items=await review(),of=id=>items.find(i=>i.id===id)
  assert.equal(of(a).reason,'same_words');assert.equal(of(b).username,null)
  assert.ok(!JSON.stringify(of(b)).includes(ann.name))
  assert.equal(items.filter(i=>i.kind==='story' && i.reason==='same_link' && i.detail==='shop-'+t+'.com').length,3)
  assert.equal(items.filter(i=>i.kind==='account').length,3)
  assert.equal(of(lee.id).detail,'deals-'+t+'.shop')
  for(const id of [own,telugu])assert.equal(of(id),undefined)
  // Everything stays where it was until somebody decides.
  assert.equal((await guest('/posts/'+a)).findable,true)
  await kim.as('/admin/review','GET',undefined,403);await guest('/admin/review','GET',undefined,401)
  await kim.as('/admin/review/story/'+a,'POST',{reason:'mine'},403)
  await chief.as('/admin/review/story/'+a,'POST',{},400)
  await chief.as('/admin/review/story/'+b,'POST',{reason:'two friends wrote it together'},204)
  await chief.as('/admin/review/account/'+lee.id,'POST',{reason:'their own shop'},204)
  const left=await review()
  assert.ok(!left.some(i=>i.id===b || i.id===lee.id) && left.some(i=>i.id===a))
  const {actions}=await chief.as('/admin/history?q=two%20friends')
  assert.equal(actions[0].target_name,'Anonymous');assert.ok(!JSON.stringify(actions).includes(ann.name))
  // A new link brings the account back.
  await pool.query("UPDATE users SET about='Now with even better deals for everybody who asks me.' WHERE id=$1",[lee.id])
  assert.ok((await review()).some(i=>i.id===lee.id))
}))
