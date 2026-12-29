import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import 'dotenv/config'
import pg from 'pg'
import bcrypt from 'bcrypt'

const api='http://127.0.0.1:'+(process.env.PORT||4000)
function session(){
  let cookie=''
  return async(path,method='GET',data,status=200)=>{
    const response=await fetch(api+path,{method,headers:{'Content-Type':'application/json',cookie},body:JSON.stringify(data)})
    assert.equal(response.status,status,method+' '+path+' returned '+response.status)
    const head=response.headers.get('set-cookie')
    if(head){assert.match(head,/HttpOnly/i);cookie=head.split(';')[0]}
    return status===204?null:response.json()
  }
}
test('public reading, private logs, scoring, likes, pagination and post ownership',async()=>{
  assert.equal(new URL(process.env.DATABASE_URL).pathname,'/longhand_test','use the disposable longhand_test database')
  const read=session(),author=session(),reader=session()
  const name='qa_'+randomUUID().slice(0,8), other=name+'b'
  const signup=username=>({username,email:username+'@example.invalid',password:randomUUID()})
  const credentials=signup(name)
  const users=[]
  const db=new pg.Pool({connectionString:process.env.DATABASE_URL})
  try{
    await read('/posts','POST',{},401)
    // Insert isolated test accounts in the test DB. Never deliver emails at startup.
    const second=signup(other)
    for(const data of [credentials,second]){
      const hash=await bcrypt.hash(data.password,10)
      const {rows:[created]}=await db.query('INSERT INTO users(username,email,password_hash,email_verified_at) VALUES ($1,$2,$3,now()) RETURNING id',[data.username,data.email,hash])
      users.push(created.id)
    }
    const {user}=await author('/auth/login','POST',credentials)
    await reader('/auth/login','POST',second)
    assert.equal((await author('/auth/me')).user.username,name)
    const data={body:'a'.repeat(100),keystroke_log:Array(100).fill([180,'c']),score:100}
    for(const n of [79,5001])await author('/posts','POST',{...data,body:'a'.repeat(n)},400)
    await author('/posts','POST',{...data,keystroke_log:[[100,'secret']]},400)
    const post=await author('/posts','POST',data,201)
    assert.equal(post.score,0)
    // Everyone else sees how it was made and never the number.
    assert.equal((await read('/posts/'+post.id)).score,null)
    assert.equal(post.score_breakdown,undefined)
    const path='/posts/'+post.id
    await read(path+'/like','POST',undefined,401)
    for(let i=0;i<2;i++)await reader(path+'/like','POST')
    const visible=await read(path)
    assert.equal(visible.like_count,1)
    assert.equal(visible.liked_by_me,false)
    assert.equal(visible.keystroke_log,undefined)
    assert.equal((await reader(path)).liked_by_me,true)
    assert.equal((await read('/users/'+name)).user.average_score,null)
    assert.equal((await reader(path+'/like','DELETE')).like_count,0)

    const thread=path+'/comments'
    const follow='/users/'+name+'/follow'
    await read(thread,'POST',{body:'anonymous'},401)
    await read(follow,'POST',undefined,401)
    await author(follow,'POST',undefined,400)
    for(let i=0;i<2;i++){
      const result=await reader(follow,'POST')
      assert.equal(result.follower_count,1)
      assert.equal(result.followed_by_me,true)
    }
    assert.equal((await reader('/auth/me')).user.following_count,1)
    const publicProfile=(await read('/users/'+name)).user
    assert.equal(publicProfile.follower_count,1)
    assert.equal(publicProfile.followed_by_me,false)
    assert.equal((await reader(path)).followed_by_me,true)
    assert.equal((await read('/users/'+name+'/followers')).people[0].username,other)
    assert.equal((await read('/users/'+other+'/following')).people[0].username,name)
    assert.ok(Array.isArray(await read('/writers')))
    for(let i=0;i<2;i++)assert.equal((await reader(follow,'DELETE')).follower_count,0)
    assert.equal((await read('/users/'+other)).user.following_count,0)
    for(const body of ['  ','x'.repeat(1001)])await reader(thread,'POST',{body},400)
    const added=await reader(thread,'POST',{body:'hello there'},201)
    assert.equal(added.user_id,users[1])
    assert.equal((await read(path)).comment_count,1)
    const first=(await read(thread)).comments[0]
    assert.equal(first.body,'hello there')
    assert.equal(first.email,undefined)
    await author(thread+'/'+added.id,'DELETE',undefined,404)
    await reader(thread+'/'+added.id,'DELETE',undefined,204)
    assert.equal((await read(thread)).total,0)
    await reader(thread,'POST',{body:'still here'},201)
    await reader(path,'DELETE',undefined,404)
    await author(path,'DELETE',undefined,204)
    await read(path,'GET',undefined,404)
    await read(thread,'GET',undefined,404)
    await reader(thread,'POST',{body:'hidden'},404)
    assert.equal((await read('/users/'+name)).user.post_count,0)
    for(const sort of ['latest','top']){
      const url='/posts?sort='+sort
      const page=await read(url)
      if(page.next_cursor){
        const more=await read(url+'&cursor='+page.next_cursor)
        assert.ok(more.posts.length && more.posts.every(p=>!page.posts.some(q=>p.id===q.id)))
      }
    }
    await author('/auth/logout','POST',undefined,204)
    assert.equal((await author('/auth/me')).user,null)
    await author('/auth/login','POST',credentials)
    assert.equal((await author('/auth/me')).user.id,user.id)
  } finally {
    // Only remove the disposable test accounts created in this run.
    try {
      await db.query('DELETE FROM likes WHERE user_id=ANY($1::uuid[]) OR post_id IN (SELECT id FROM posts WHERE user_id=ANY($1::uuid[]))',[users])
      await db.query('DELETE FROM posts WHERE user_id=ANY($1::uuid[])',[users])
      await db.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[users])
    } finally {await db.end()}
  }
})
