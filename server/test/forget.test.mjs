// Run `npm run build` first.
import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'
import 'dotenv/config'
import pg from 'pg'

assert.equal(new URL(process.env.DATABASE_URL).pathname,'/longhand_test')
const {forgetOldCounts,keepForgetting,keptDays}=await import('../dist/forget.js'),{db}=await import('../dist/db.js')
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL}),utc="(now() AT TIME ZONE 'UTC')::date"
const ages=[0,28,399,400,401,500,1000],today=()=>new Date().toISOString().slice(0,10)
const fill=async()=>{await empty();for(const age of ages){
  await pool.query(`INSERT INTO reading_counts VALUES(${utc}-$1::int,'view','guide','test',1)`,[age]);await pool.query(`INSERT INTO reading_visits VALUES(${utc}-$1::int,'test','guide',2,1)`,[age])}}
const empty=async()=>{await pool.query("DELETE FROM reading_counts WHERE detail='test'");await pool.query("DELETE FROM reading_visits WHERE source='test'")}
const left=async()=>{const of=async(t,w)=>(await pool.query(`SELECT ${utc}-day AS age FROM ${t} WHERE ${w}='test' ORDER BY 1`)).rows.map(r=>r.age);return [await of('reading_counts','detail'),await of('reading_visits','source')]}
const until=async(ok,ms=9000)=>{for(const end=Date.now()+ms;Date.now()<end;await new Promise(r=>setTimeout(r,25)))if(await ok())return;throw Error('it never happened')}
const kept=[[0,28,399,400],[0,28,399,400]]
after(async()=>{await empty();await pool.end();await db.end()})

test('day 400 is kept and day 401 goes, whatever time zone anyone is in, and nothing else is touched',async()=>{
  assert.equal(keptDays,400)
  const others=async()=>(await pool.query("SELECT (SELECT count(*) FROM users) AS users,(SELECT count(*) FROM posts) AS posts,(SELECT count(*) FROM comments) AS comments,(SELECT count(*) FROM reports) AS reports,(SELECT count(*) FROM drafts) AS drafts")).rows[0]
  const before=await others()
  for(const zone of ['UTC','Pacific/Kiritimati','Etc/GMT+12','Asia/Kolkata']){
    await fill();const c=await db.connect();await c.query("SET TIME ZONE '"+zone+"'");c.release()
    assert.equal(await forgetOldCounts(),today());assert.deepEqual(await left(),kept,zone)
  }
  assert.equal(await forgetOldCounts(),today(),'again is harmless');assert.deepEqual(await left(),kept)
  assert.deepEqual(await others(),before)
})
test('several copies take turns, and one that finds another busy leaves it alone',async()=>{
  await fill();const c=await pool.connect()
  try{
    await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(451093)')
    assert.equal(await forgetOldCounts(),undefined);assert.deepEqual((await left())[0],ages)
    const stop=keepForgetting(forgetOldCounts,40)
    try{await new Promise(r=>setTimeout(r,200));assert.deepEqual((await left())[0],ages);await c.query('COMMIT');await until(async()=>(await left())[0].length===4)}finally{stop()}
  }finally{c.release()}
  await fill();await Promise.all(Array.from({length:6},()=>forgetOldCounts()));assert.deepEqual(await left(),kept)
})
test('it runs once for each new day without a restart, never twice at a time, and tries again after a failure',async()=>{
  let runs=0,at=0,most=0;const said=[],warn=console.warn;console.warn=(...a)=>said.push(a.join(' '))
  const answers=['2001-01-01','2001-01-02',Object.assign(Error('host secret.db.example refused'),{code:'ECONNREFUSED'}),undefined,today()]
  const stop=keepForgetting(async()=>{at++;most=Math.max(most,at);const a=answers[runs++];await new Promise(r=>setTimeout(r,30));at--;if(a instanceof Error)throw a;return a},10)
  try{await until(()=>runs===5);await new Promise(r=>setTimeout(r,250))}finally{stop();console.warn=warn}
  assert.equal(runs,5,'an old day, the next one, a failure and a busy one are each followed by another try, and today is not');assert.equal(most,1)
  assert.equal(said.length,1);assert.match(said[0],/ECONNREFUSED/);assert.doesNotMatch(said[0],/secret/)
})
test('lost connections do not stop it',async()=>{
  await fill();const warn=console.warn;console.warn=()=>{};let fail=3
  const stop=keepForgetting(async()=>{
    if(fail-->0){const c=await db.connect();const {rows:[{pid}]}=await c.query('SELECT pg_backend_pid() AS pid');c.on('error',()=>{});await pool.query('SELECT pg_terminate_backend($1)',[pid]);try{await c.query('SELECT 1')}finally{c.release(true)}}
    return forgetOldCounts()
  },30)
  try{await until(async()=>(await left())[0].length===4);assert.deepEqual(await left(),kept);assert.ok(fail<0)}finally{stop();console.warn=warn}
})
test('a connection lost in the middle of a cleanup fails that try only, and the API goes on',async()=>{
  await fill();const said=[],warn=console.warn,c=await pool.connect();console.warn=(...a)=>said.push(a.join(' '))
  // Another connection holds the table, so the cleanup is waiting halfway when its own connection ends.
  await c.query('BEGIN');await c.query('LOCK TABLE reading_visits IN ACCESS EXCLUSIVE MODE')
  const stop=keepForgetting(forgetOldCounts,60)
  try{
    await until(async()=>(await pool.query("SELECT pg_terminate_backend(pid) AS ended FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND query LIKE 'DELETE FROM reading_visits%'")).rows[0]?.ended)
    await until(()=>said.length>0);assert.match(said[0],/57P01|ECONNRESET|Error$/);assert.doesNotMatch(said.join(),/postgres|127\.0|DELETE/)
    await c.query('COMMIT');await until(async()=>(await left())[1].length===4);assert.deepEqual(await left(),kept)
  }finally{stop();console.warn=warn;await c.query('ROLLBACK').catch(()=>{});c.release()}
})
test('the API cleans up when it starts, also when counting is off',async()=>{
  await fill();const s=createServer().listen(0,'127.0.0.1');await once(s,'listening');const {port}=s.address();s.close();await once(s,'close')
  const child=spawn(process.execPath,['dist/index.js'],{cwd:fileURLToPath(new URL('..',import.meta.url)),stdio:'ignore',env:{...process.env,NODE_ENV:'test',PORT:String(port),SCARR_MEASURE:''}})
  try{await until(async()=>(await left())[0].length===4,20000);assert.deepEqual(await left(),kept)}finally{child.kill();await once(child,'exit')}
})
