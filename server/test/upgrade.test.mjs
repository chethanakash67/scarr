// Applies the migrations to a database that is already in use, inside a schema of its own.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile,readdir} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import 'dotenv/config'
import pg from 'pg'

const folder=new URL('../migrations/',import.meta.url)
for(const filled of [true,false])test('sitemap numbers and visit totals are added to '+(filled?'existing records':'an empty database'),async()=>{
  assert.equal(new URL(process.env.DATABASE_URL).pathname,'/longhand_test')
  const c=new pg.Client({connectionString:process.env.DATABASE_URL}),schema='upgrade_'+randomUUID().slice(0,8);await c.connect()
  const run=async which=>{for(const f of (await readdir(folder)).filter(f=>f.endsWith('.sql') && which(f)).sort())await c.query(await readFile(new URL(f,folder),'utf8'))}
  try{
    await c.query('CREATE SCHEMA '+schema);await c.query('SET search_path TO '+schema+',public')
    await c.query('BEGIN');await run(f=>f<'020');await c.query('COMMIT')
    const add=async(name,at)=>(await c.query("INSERT INTO users(username,email,password_hash,created_at) VALUES($1::text,$1||'@example.invalid','x',$2) RETURNING id",[name,at])).rows[0].id
    const post=async(user,at,gone=null)=>(await c.query("INSERT INTO posts(user_id,body,char_count,score,score_breakdown,keystroke_log,created_at,deleted_at) VALUES($1,repeat('a',90),90,0,'{}','[]',$2,$3) RETURNING id",[user,at,gone])).rows[0].id
    let ids=[],people=[]
    if(filled){
      people=[await add('late','2025-02-02')];people.unshift(await add('early','2025-01-01'))
      ids=[await post(people[1],'2025-03-03')];ids.unshift(await post(people[0],'2025-02-03','2025-02-04'));ids.unshift(await post(people[0],'2025-01-03'))
      await c.query("INSERT INTO reading_counts VALUES('2025-01-01','arrive','story','search',7),('2025-01-01','next_story','story','',3)")
    }
    const rows=async table=>(await c.query('SELECT * FROM '+table+' ORDER BY id')).rows.map(({sitemap_number,...r})=>r)
    const before=[await rows('users'),await rows('posts'),(await c.query('SELECT * FROM reading_counts ORDER BY name')).rows]
    await c.query('BEGIN');await run(f=>f>='020');await c.query('COMMIT')
    assert.deepEqual([await rows('users'),await rows('posts'),(await c.query('SELECT * FROM reading_counts ORDER BY name')).rows],before,'nothing else changed')
    const order=async table=>(await c.query('SELECT id FROM '+table+' ORDER BY sitemap_number')).rows.map(r=>r.id)
    assert.deepEqual([await order('users'),await order('posts')],[people,ids],'in the order they were made, deleted ones too')
    assert.equal((await c.query('SELECT count(*)::int AS n FROM reading_visits')).rows[0].n,0,'no history is made up')
    // The version that is still running while this is applied knows nothing of the numbers.
    const next=await add('next','2020-01-01'),last=await post(next,'2020-01-01')
    assert.deepEqual([(await order('users')).at(-1),(await order('posts')).at(-1)],[next,last])
    assert.deepEqual((await c.query('SELECT sitemap_number::int AS n FROM posts ORDER BY 1')).rows.map(r=>r.n),filled?[1,2,3,4]:[1])
    await assert.rejects(c.query("INSERT INTO reading_visits VALUES('2026-01-01','search','story',2,3)"),{code:'23514'})
  }finally{await c.query('ROLLBACK').catch(()=>{});await c.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');await c.end()}
})
