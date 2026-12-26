import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import 'dotenv/config'
import pg from 'pg'
import bcrypt from 'bcrypt'

function agent(){
  let cookie=''
  return async(path,method='GET',payload,status=200)=>{
    const r=await fetch('http://127.0.0.1:'+(process.env.PORT||4000)+path,{
      method,headers:{cookie,'content-type':'application/json'},body:JSON.stringify(payload)})
    if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0]
    const data=r.status===204?null:await r.json()
    assert.equal(r.status,status,method+' '+path+' '+(data?.error||r.status))
    return data
  }
}
test('chosen names, private settings, appreciation, discovery and following',async()=>{
  assert.equal(new URL(process.env.DATABASE_URL).pathname,'/longhand_test')
  const pool=new pg.Pool({connectionString:process.env.DATABASE_URL})
  const [me,writer,other,guest]=[agent(),agent(),agent(),agent()]
  const tag='p'+randomUUID().slice(0,8)
  const body={email:tag+'@example.invalid',display_name:'Same Name',password:tag,confirm_password:tag}
  const ids=[]
  try{
    for(const username of [undefined,'two words',' space','x']){
      await me('/auth/signup','POST',{...body,username},400)
    }
    await me('/auth/signup','POST',{...body,username:tag,display_name:'  '},400)
    for(const [i,request] of [me,writer,other].entries()){
      // Sign-up needs an emailed code, covered in identity.test.mjs. Never send mail here.
      const {rows:[user]}=await pool.query('INSERT INTO users(username,email,password_hash,display_name,email_verified_at) VALUES ($1,$2,$3,$4,now()) RETURNING id',
        [tag+i,i+body.email,await bcrypt.hash(tag,10),body.display_name])
      ids.push(user.id)
      await request('/auth/login','POST',{email:i+body.email,password:tag})
    }
    await guest('/auth/signup','POST',{...body,username:tag.toUpperCase()+'0'},409)
    const profile={username:tag+'new',display_name:'Same Name',headline:'A headline',location:'Home',about:'My bio',website:'https://example.org',theme:'forest'}
    // A username is chosen once. Only accounts still waiting to choose one can send it.
    assert.match((await me('/me/profile','PATCH',profile,400)).error,/can’t be changed/)
    const {username:_,...rest}=profile
    assert.equal((await me('/me/profile','PATCH',rest)).username,tag+'0')
    await me('/me/profile','PATCH',{...profile,username:tag+'0'})
    await pool.query('UPDATE users SET needs_username=true WHERE id=$1',[ids[0]])
    await me('/me/profile','PATCH',{...profile,username:tag+'1'},409)
    await me('/me/profile','PATCH',rest)
    assert.equal((await me('/auth/me')).user.needs_username,true)
    await me('/me/profile','PATCH',{...profile,website:'javascript:alert(1)'},400)
    assert.equal((await me('/me/profile','PATCH',profile)).username,profile.username)
    assert.equal((await me('/auth/me')).user.needs_username,false)
    await me('/me/profile','PATCH',{...profile,username:tag+'x'},400)
    const prefs={dob:'1998-02-11',home_feed:'following',show_birthday:false}
    await guest('/me/settings','GET',undefined,401)
    await me('/me/settings','PATCH',{...prefs,dob:'3000-01-01'},400)
    await me('/me/settings','PATCH',prefs,204)
    assert.equal((await me('/me/settings')).dob,prefs.dob)
    const url='/users/'+profile.username
    const pub=(await guest(url)).user
    assert.equal(pub.display_name,'Same Name')
    assert.equal(pub.about,profile.about)
    assert.equal(pub.birthday,null)
    for(const key of ['dob','email','home_feed','appreciations_given'])assert.ok(!(key in pub))
    await me('/me/settings','PATCH',{...prefs,show_birthday:true},204)
    assert.equal((await guest(url)).user.birthday,'February 11')
    await me('/me/settings','PATCH',{...prefs,dob:'1998-03-05',show_birthday:true},204)
    assert.equal((await guest(url)).user.birthday,'March 5')
    const target='/accounts/'+ids[2]+'/appreciation'
    await guest(target,'POST',undefined,401)
    await other(target,'POST',undefined,400)
    for(let i=0;i<2;i++){
      const p=await me(target,'POST')
      assert.equal(p.appreciation_count,1)
      assert.equal(p.appreciated_by_me,true)
    }
    assert.equal((await guest('/users/'+tag+'2')).user.appreciated_by_me,false)
    assert.equal((await me('/auth/me')).user.following_count,0)
    assert.equal((await me(target,'DELETE')).appreciation_count,0)
    await me('/users/'+tag+'1/follow','POST')
    const post={body:'a'.repeat(100),keystroke_log:Array(150).fill([100,'c'])}
    await writer('/posts','POST',post,201)
    // Members may publish 12 times in 15 minutes from one address, shared by every test file.
    const insert=async(owner,text)=>(await pool.query(`INSERT INTO posts(user_id,body,char_count,score,score_breakdown,keystroke_log)
      VALUES($1,$2,char_length($2),0,'{}','[]') RETURNING id`,[owner,text])).rows[0].id
    await insert(ids[2],post.body)
    const order=async sort=>(await me('/posts?sort='+sort)).posts.filter(p=>ids.includes(p.user_id)).map(p=>p.user_id)
    assert.deepEqual(await order('for-you'),[ids[1],ids[2]])
    await pool.query(`WITH voters AS (INSERT INTO users(username,email,password_hash)
      SELECT $1::text||'v'||n,$1::text||'v'||n||'@example.invalid','test' FROM generate_series(1,12) n RETURNING id)
      INSERT INTO appreciations SELECT id,$2 FROM voters`,[tag,ids[2]])
    assert.deepEqual(await order('for-you'),[ids[2],ids[1]])
    assert.deepEqual(await order('home'),[ids[1]])
    assert.deepEqual(await order('following'),[ids[1]])
    const writerInfo={pronouns:'they/them',work:'Writer',education:'College',topics:['Reading','Design'],
      languages:['English'],links:[{label:'Portfolio',url:'https://example.org/books'}]}
    await me('/me/profile','PATCH',{...profile,writer:{...writerInfo,topics:['Design','design']}},400)
    await me('/me/profile','PATCH',{...profile,writer:{...writerInfo,links:[{label:'X',url:'javascript:alert(1)'}]}},400)
    await me('/me/profile','PATCH',{...profile,writer:writerInfo})
    assert.deepEqual((await guest(url)).user.writer,writerInfo)
    const stories=[]
    for(let i=0;i<4;i++){
      stories.push((await me('/posts','POST',{...post,body:'story '+i+' '+post.body},201)).id)
    }
    const path='/posts/'+stories[0]
    await guest(path+'/pin','POST',undefined,401)
    await writer(path+'/pin','POST',undefined,404)
    await me(path+'/pin','POST',undefined,204)
    await me(path+'/pin','POST',undefined,204)
    assert.equal((await guest(url)).posts[0].id,stories[0])
    assert.equal((await guest(url+'?q=STORY%203')).posts.length,1)
    const accented=await insert(ids[0],'École was closed '+post.body)
    for(const q of ['école','ÉCOLE'])assert.equal((await guest(url+'?q='+encodeURIComponent(q))).posts[0]?.id,accented)
    await me('/posts/'+accented,'DELETE',undefined,204)
    const impossible=Buffer.from(JSON.stringify(['0000-01-01T00:00:00Z',randomUUID(),0])).toString('base64url')
    await guest('/posts?cursor='+impossible,'GET',undefined,400)
    const odd=await fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/auth/login',{method:'POST',headers:{'content-type':'application/json; charset=nope'},body:'{}'})
    assert.equal(odd.status,415)
    for(let i=1;i<=2;i++)await me('/posts/'+stories[i]+'/pin','POST',undefined,204)
    await me('/posts/'+stories[3]+'/pin','POST',undefined,409)
    await me(path+'/pin','DELETE',undefined,204)
    await guest('/me/bookmarks','GET',undefined,401)
    await guest('/me/insights','GET',undefined,401)
    await writer(path+'/bookmark','POST',undefined,204)
    await writer(path+'/bookmark','POST',undefined,204)
    assert.equal((await writer('/me/bookmarks')).posts.length,1)
    assert.equal((await me('/me/bookmarks')).posts.length,0)
    assert.equal((await guest(path)).bookmarked,false)
    assert.equal((await writer(path)).bookmarked,true)
    await writer(path+'/like','POST')
    await writer(path+'/comments','POST',{body:'An actual reply'},201)
    const replies='/accounts/'+ids[1]+'/replies'
    assert.equal((await writer(replies)).replies.length,1)
    assert.equal((await guest(replies)).replies.length,0)
    await writer('/me/settings','PATCH',{...prefs,show_replies:true},204)
    assert.equal((await guest(replies)).replies[0].post_id,stories[0])
    const insight=await me('/me/insights')
    assert.equal(insight.daily.length,28)
    assert.equal(insight.daily.reduce((sum,d)=>sum+d.count,0),4)
    assert.equal(insight.comments,1)
    assert.equal(insight.likes,1)
    assert.equal(insight.words,12)
    await writer(path+'/bookmark','DELETE',undefined,204)
    assert.equal((await writer('/me/bookmarks')).posts.length,0)
    await writer(path+'/bookmark','POST',undefined,204)
    await me(path,'DELETE',undefined,204)
    assert.equal((await writer('/me/bookmarks')).posts.length,0)
    assert.equal((await guest(replies)).replies.length,0)
    assert.equal((await me('/me/insights')).comments,0)
    await me('/auth/logout-all','POST',undefined,204)
    assert.equal((await me('/auth/me')).user,null)
  }finally{
    await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[]) OR username LIKE $2',[ids,tag+'v%'])
    await pool.end()
  }
})
