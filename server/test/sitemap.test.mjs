import {test} from 'node:test'
import assert from 'node:assert/strict'
import bcrypt from 'bcrypt'
import {setup} from './support.mjs'

const size=10000,words=' I missed the last bus on my first day and walked home in the rain, laughing at myself.'
const from=file=>(file-1)*size+1
// Fills chosen numbers directly, in files that nothing else uses, so the exact sizes are known.
const tools=(pool,t)=>({
  stories:(user,first,last)=>pool.query(`INSERT INTO posts(user_id,body,char_count,score,score_breakdown,keystroke_log,sitemap_number) OVERRIDING SYSTEM VALUE
    SELECT $1,$2||n,char_length($2||n),0,'{}','[]',n FROM generate_series($3::bigint,$4::bigint) n`,[user.id,t+words,first,last]),
  writers:(first,last)=>pool.query(`WITH made AS (INSERT INTO users(username,email,password_hash,email_verified_at,sitemap_number) OVERRIDING SYSTEM VALUE
      SELECT 'zy'||left(md5($1||n),20),$1||'w'||n||'@example.invalid','test',now(),n FROM generate_series($2::bigint,$3::bigint) n RETURNING id)
    INSERT INTO posts(user_id,body,char_count,score,score_breakdown,keystroke_log) SELECT id,$4,char_length($4),0,'{}','[]' FROM made`,[t,first,last,t+words])
})
/** Reads the sitemap like a search engine: the list first, then every file in it. */
async function crawl(ask,kind,at=1,to=Infinity){
  const files=(await ask('/public-pages?kind=files')).files[kind].filter(f=>f>=at && f<=to),where=new Map()
  await Promise.all([0,1,2,3].map(async i=>{for(let k=i;k<files.length;k+=4)for(const name of (await ask('/public-pages?file='+files[k]+'&kind='+kind))[kind]){assert.ok(!where.has(name),'listed twice');where.set(name,files[k])}}))
  return {files,where,sizes:files.map(f=>[...where.values()].filter(x=>x===f).length)}
}

test('files of 9,999 to 40,001 stories are full, and deleting an account moves no other story',()=>setup(async({pool,t,add,guest})=>{
  const password='correct horse',old=await add('old',t+'old@example.invalid',await bcrypt.hash(password,4)),kim=await add('kim'),{stories}=tools(pool,t)
  const first=41000,read=()=>crawl(guest,'posts',first,first+9)
  // The oldest story, and one more in the middle of the second file, belong to someone who leaves.
  await stories(old,from(first),from(first));let made=1,before=new Map()
  for(const [want,sizes] of [[9999,[9999]],[10000,[10000]],[10001,[10000,1]],[19999,[10000,9999]],[20000,[10000,10000]],[20001,[10000,10000,1]],[40001,[10000,10000,10000,10000,1]]]){
    if(want===19999){await stories(old,from(first)+10500,from(first)+10500);await stories(kim,from(first)+made,from(first)+10499);await stories(kim,from(first)+10501,from(first)+want-1)}
    else await stories(kim,from(first)+made,from(first)+want-1)
    made=want
    const {where,sizes:got,files}=await read()
    assert.deepEqual(got,sizes,String(want));assert.equal(where.size,want);assert.deepEqual(files,sizes.map((_,i)=>first+i))
    for(const [id,file] of before)assert.equal(where.get(id),file)
    before=where
  }
  const gone=new Set((await pool.query('SELECT id FROM posts WHERE user_id=$1',[old.id])).rows.map(r=>r.id));assert.equal(gone.size,2)
  await old.as('/me','DELETE',{username:old.name,password,when:'now'},204)
  const after=await read()
  assert.deepEqual(after.sizes,[9999,9999,10000,10000,1]);assert.equal(after.where.size,39999)
  for(const [id,file] of before)assert.equal(after.where.get(id),gone.has(id)?undefined:file)
  // A file loses its last story: it is no longer listed, and the ones around it stay.
  await pool.query('DELETE FROM posts WHERE user_id=$1 AND sitemap_number BETWEEN $2 AND $3',[kim.id,from(first+2),from(first+3)-1])
  const rest=await read();assert.deepEqual(rest.files,[first,first+1,first+3,first+4]);assert.deepEqual((await guest('/public-pages?file='+(first+2))).posts,[])
  for(const [id,file] of after.where)if(file!==first+2)assert.equal(rest.where.get(id),file)
}))

test('writers fill several files too, and keep theirs when others leave',()=>setup(async({pool,t,guest})=>{
  const {writers}=tools(pool,t),first=42000,read=()=>crawl(guest,'people',first,first+9)
  try{
    await writers(from(first),from(first)+9999);assert.deepEqual((await read()).sizes,[10000])
    await writers(from(first+1),from(first+1)+10000);const before=await read();assert.deepEqual(before.sizes,[10000,10000,1])
    const {rows}=await pool.query('DELETE FROM users WHERE sitemap_number IN ($1,$2) RETURNING username',[from(first),from(first)+7]);assert.equal(rows.length,2)
    const after=await read(),left=new Set(rows.map(r=>r.username));assert.deepEqual(after.sizes,[9998,10000,1])
    for(const [name,file] of before.where)assert.equal(after.where.get(name),left.has(name)?undefined:file)
  }finally{await pool.query("DELETE FROM users WHERE email LIKE $1||'w%@example.invalid'",[t])}
}))

test('hiding, suspending and closing take pages out, and bringing them back puts them where they were',()=>setup(async({pool,t,add,guest})=>{
  const {stories}=tools(pool,t),kim=await add('kim'),first=43000
  await stories(kim,from(first)+5,from(first)+5);await stories(kim,from(first+1)+5,from(first+1)+5)
  const [a,b]=(await pool.query('SELECT id FROM posts WHERE user_id=$1 ORDER BY sitemap_number',[kim.id])).rows.map(r=>r.id)
  const look=async()=>({stories:[...(await crawl(guest,'posts',first,first+1)).where],writer:(await crawl(guest,'people')).where.get(kim.name)??null})
  const all=await look();assert.deepEqual(all.stories.sort(),[[a,first],[b,first+1]].sort());assert.ok(all.writer)
  const change=(q,id)=>pool.query(q,[id])
  await change('UPDATE posts SET deleted_at=now(),hidden_at=now() WHERE id=$1',a);assert.deepEqual(await look(),{stories:[[b,first+1]],writer:all.writer})
  await change('UPDATE posts SET deleted_at=null,hidden_at=null WHERE id=$1',a)
  for(const [off,on] of [['suspended_at=now()','suspended_at=null'],["delete_after=now()+interval '30 days'",'delete_after=null']]){
    await change('UPDATE users SET '+off+' WHERE id=$1',kim.id);assert.deepEqual(await look(),{stories:[],writer:null},off)
    await change('UPDATE users SET '+on+' WHERE id=$1',kim.id);const back=await look();assert.deepEqual({...back,stories:back.stories.sort()},{...all,stories:all.stories.sort()},on)
  }
  // An anonymous story is listed, and its writer is not listed because of it.
  await change('UPDATE posts SET is_anonymous=true WHERE user_id=$1',kim.id);const veiled=await look();assert.deepEqual([veiled.stories.length,veiled.writer],[2,null])
}))

test('every story that stays is listed once while others are published and deleted',()=>setup(async({pool,t,add,guest})=>{
  const {stories}=tools(pool,t),kim=await add('kim'),busy=await add('busy'),first=44000
  // Every fourth one stays. The rest go, one by one, from the oldest to the newest.
  await stories(kim,from(first),from(first)+20199)
  await pool.query('UPDATE posts SET user_id=$2 WHERE user_id=$1 AND sitemap_number%4<>0',[kim.id,busy.id])
  const staying=new Map((await pool.query('SELECT id,((sitemap_number-1)/10000+1)::int AS file FROM posts WHERE user_id=$1',[kim.id])).rows.map(r=>[r.id,r.file]))
  let done=false,made=0,removed=0
  const publish=async()=>{while(!done){await stories(busy,from(first)+20200+made,from(first)+20200+made);made++}}
  const remove=async()=>{while(!done){removed+=(await pool.query('DELETE FROM posts WHERE id IN (SELECT id FROM posts WHERE user_id=$1 ORDER BY sitemap_number LIMIT 40)',[busy.id])).rowCount}}
  const work=[publish(),remove()]
  try{
    for(let i=0;i<8 || ((made<=20 || removed<=500) && i<60);i++){
      const {where}=await crawl(guest,'posts',first,first+9)
      for(const [id,file] of staying)assert.equal(where.get(id),file,'a story that nobody touched was missed or moved')
    }
  }finally{done=true;await Promise.all(work)}
  assert.ok(made>20 && removed>500,made+' published, '+removed+' deleted')
}))

test('file numbers are whole numbers from 1 to 50,000, and the highest ones work',()=>setup(async({pool,t,add,guest})=>{
  const {stories}=tools(pool,t),kim=await add('kim'),numbers=[9,99,999,9999,10000,10001,49999,50000]
  for(const n of numbers){await stories(kim,from(n),from(n));await stories(kim,from(n)+9999,from(n)+9999)}
  const {files}=await guest('/public-pages?kind=files');for(const n of numbers)assert.ok(files.posts.includes(n),String(n))
  assert.deepEqual(files.posts,[...files.posts].sort((a,b)=>a-b));assert.equal(new Set(files.posts).size,files.posts.length)
  for(const n of numbers)assert.equal((await guest('/public-pages?file='+n+'&kind=posts')).posts.length,2,String(n))
  assert.deepEqual(await guest('/public-pages?file=48000'),{posts:[],people:[]})
  const plain=await guest('/public-pages'),one=await guest('/public-pages?file=1');assert.deepEqual(plain,{...one,files})
  for(const bad of ['0','50001','-1','1.5','01','','x','1e3','0x10','%201','99999999999999999999','1&file=2'])await guest('/public-pages?file='+bad,'GET',undefined,400)
  await guest('/public-pages?file=1&kind=nothing','GET',undefined,400)
}))

test('a new story gets the next number, no number is used again, and nobody is shown one',()=>setup(async({pool,t,add,story,guest})=>{
  const kim=await add('kim'),number=async id=>+(await pool.query('SELECT sitemap_number AS n FROM posts WHERE id=$1',[id])).rows[0].n
  const a=await story(kim,t+' a'+words),n=await number(a);await pool.query('DELETE FROM posts WHERE id=$1',[a])
  const b=await story(kim,t+' b'+words);assert.ok(await number(b)>n)
  await assert.rejects(pool.query('UPDATE posts SET sitemap_number=1 WHERE id=$1',[b]))
  for(const answer of await Promise.all([guest('/posts/'+b),guest('/users/'+kim.name),guest('/posts?sort=latest'),kim.as('/auth/me'),kim.as('/me/settings'),kim.as('/me/export')]))assert.ok(!JSON.stringify(answer).includes('sitemap'))
}))
