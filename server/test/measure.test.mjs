// Run `npm run build` first. Counting is off on the test API, so this starts its own small one.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import 'dotenv/config'
import express from 'express'

// Totals are kept by the day in UTC. The database may be in another time zone.
const utc="(now() AT TIME ZONE 'UTC')::date"

test('reading counts hold totals only, refuse anything else and are off by default',async()=>{
  assert.equal(new URL(process.env.DATABASE_URL).pathname,'/longhand_test')
  const {db}=await import('../dist/db.js'),ok=(_q,_s,next)=>next()
  const start=async on=>{
    process.env.SCARR_MEASURE=on
    const {measure}=await import('../dist/measure.js?'+(on||'off')),app=express()
    measure(app,{signedIn:ok,adminOnly:ok,limit:()=>ok});app.use((e,_q,res,_n)=>res.status(400).json({error:e.name}))
    const s=app.listen(0,'127.0.0.1');await once(s,'listening');return {s,url:'http://127.0.0.1:'+s.address().port}
  }
  const off=await start(''),on=await start('on')
  const send=(url,events,extra={})=>fetch(url+'/measure',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({events,...extra})}).then(r=>r.status)
  const read=async()=>(await db.query(`SELECT coalesce(sum(count),0)::int AS n FROM reading_counts WHERE day=${utc} AND name='next_story'`)).rows[0].n
  try{
    const first=await read(),event={name:'next_story',page:'story'}
    assert.equal(await send(off.url,[event]),404);assert.equal(await read(),first)
    assert.deepEqual(await Promise.all(Array.from({length:20},()=>send(on.url,[event,event,{name:'view',page:'home'}]))),Array(20).fill(204))
    assert.equal(await read(),first+40)
    for(const bad of [[{...event,path:'/post/1'}],[{name:'view',page:'/u/kim'}],[{name:'search',page:'home'}],[{name:'arrive',page:'home',detail:'https://x.test'}],[],Array(21).fill(event)])assert.equal(await send(on.url,bad),400,JSON.stringify(bad))
    assert.equal(await send(on.url,[event],{user:'kim'}),400);assert.equal(await read(),first+40)
    await db.query(`INSERT INTO reading_counts(day,name,page,detail,count) VALUES(${utc},'INP','guide','poor',2) ON CONFLICT(day,name,page,detail) DO UPDATE SET count=2`)
    const seen=await (await fetch(on.url+'/admin/reading')).json()
    assert.equal(seen.on,true);assert.equal(seen.counts.find(c=>c.name==='INP' && c.page==='guide').count,null,'a few visits could be one person')
    assert.deepEqual((await db.query("SELECT column_name FROM information_schema.columns WHERE table_name='reading_counts' ORDER BY 1")).rows.map(r=>r.column_name),['count','day','detail','name','page'])
  }finally{off.s.close();on.s.close();await db.query(`DELETE FROM reading_counts WHERE day=${utc} AND (name='next_story' OR (name='INP' AND page='guide'))`);}
})

test('a share is worked out from the same visits, for each source by itself, and never from a small group',async()=>{
  const {db}=await import('../dist/db.js'),ok=(_q,_s,next)=>next()
  process.env.SCARR_MEASURE='on'
  const {measure,shareOf}=await import('../dist/measure.js?on'),app=express()
  measure(app,{signedIn:ok,adminOnly:ok,limit:()=>ok});app.use((e,_q,res,_n)=>res.status(400).json({error:e.name}))
  const s=app.listen(0,'127.0.0.1');await once(s,'listening');const url='http://127.0.0.1:'+s.address().port
  const day=(n=0)=>new Date(Date.now()+n*86400000).toISOString().slice(0,10)
  const send=(...events)=>fetch(url+'/measure',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({events})}).then(r=>r.status)
  const visit=(detail,page='story',d=day())=>({name:'visit',page,detail,day:d}),went=(detail,page='story',d=day())=>({name:'went_on',page,detail,day:d})
  const kept=(await db.query('SELECT day::text,source,landing,visits,went_on FROM reading_visits')).rows
  const rows=async()=>Object.fromEntries((await db.query('SELECT day::text,source,landing,visits,went_on FROM reading_visits')).rows.map(r=>[[r.day,r.source,r.landing].join(' '),[r.visits,r.went_on]]))
  const seen=async()=>(await fetch(url+'/admin/reading')).json()
  await db.query('DELETE FROM reading_visits')
  try{
    assert.deepEqual((await seen()).search,{visits:null,went_on:null,share:null},'nothing yet is no share, not 0%')
    // Many at once, in different orders: 40 from a search and 12 of them went on, and other sources beside them.
    await Promise.all(Array.from({length:40},(_,i)=>send(...(i%2?[visit('search'),visit('direct')]:[visit('direct'),visit('search')]),visit('link'),...(i<8?[visit('unknown')]:[]),...(i<20?[visit('paid')]:[]),visit('search','home'))))
    await Promise.all([...Array(12).fill('search'),...Array(30).fill('direct'),...Array(3).fill('link'),...Array(8).fill('unknown'),...Array(5).fill('paid')].map(x=>send(went(x))))
    assert.deepEqual(await rows(),{[day()+' search story']:[40,12],[day()+' direct story']:[40,30],[day()+' link story']:[40,3],[day()+' unknown story']:[8,8],[day()+' paid story']:[20,5],[day()+' search home']:[40,0]})
    let page=await seen();const of=(source,landing='story')=>{const {visits,went_on,share}=page.visits.find(v=>v.source===source && v.landing===landing);return [visits,went_on,share]}
    assert.deepEqual(page.search,{visits:40,went_on:12,share:30})
    assert.deepEqual([of('direct'),of('paid')],[[40,30,75],[20,5,25]])
    // Nearly nobody, or nearly everybody, would tell what the few others did.
    assert.deepEqual([of('link'),of('unknown'),of('search','home')],[[40,null,null],[8,null,null],[40,null,null]])
    // Sent again and again, more of them went on than there were visits. That can't be.
    await Promise.all(Array.from({length:60},()=>send(went('search'))));assert.deepEqual((await rows())[day()+' search story'],[40,40])
    await send(went('link','guide'));assert.equal((await rows())[day()+' link guide'],undefined,'there was no such visit')
    // Yesterday's visit can go on today. Clocks that are far off are ignored, in both numbers.
    await send(visit('search','story',day(-1)),went('search','story',day(-1)),visit('search','story',day(-9)),went('search','story',day(-9)),visit('search','story',day(5)))
    const all=await rows();assert.deepEqual(all[day(-1)+' search story'],[1,1]);assert.equal(Object.keys(all).filter(k=>k.startsWith(day(-9)) || k.startsWith(day(5))).length,0)
    // 28 days are added up, and what was counted before is apart and has no share.
    await db.query('DELETE FROM reading_visits');await db.query("INSERT INTO reading_visits VALUES($1,'search','story',30,10),($2,'search','story',30,10),($3,'search','story',500,400)",[day(),day(-27),day(-28)])
    page=await seen();assert.deepEqual(page.search,{visits:60,went_on:20,share:33.3})
    await send({name:'arrive',page:'story',detail:'search'},{name:'next_story',page:'story'});page=await seen()
    assert.deepEqual(page.before.map(b=>b.name),['arrive','next_story']);assert.ok(!page.counts.some(c=>['arrive','next_story','visit','went_on'].includes(c.name)));assert.deepEqual(page.search,{visits:60,went_on:20,share:33.3})
    for(const bad of [{...visit('search'),path:'/post/1'},{...visit('https://google.com')},{...visit('search'),id:'1'},{...visit('search'),day:'yesterday'},{...visit('search'),user:'kim'},{name:'visit',page:'story',detail:'search'},{...visit('search','/u/kim')}])assert.equal(await send(bad),400,JSON.stringify(bad))
    assert.deepEqual((await db.query("SELECT column_name FROM information_schema.columns WHERE table_name='reading_visits' AND table_schema='public' ORDER BY 1")).rows.map(r=>r.column_name),['day','landing','source','visits','went_on'])
    for(let visits=0;visits<40;visits++)for(let went_on=0;went_on<=visits;went_on++){const x=shareOf({visits,went_on});if(x.share!==null)assert.ok(went_on>=5 && visits-went_on>=5 && x.share<=100);else assert.equal(x.went_on,null)}
  }finally{
    s.close();await db.query('DELETE FROM reading_visits');for(const k of kept)await db.query('INSERT INTO reading_visits VALUES($1,$2,$3,$4,$5)',Object.values(k))
    await db.query(`DELETE FROM reading_counts WHERE day=${utc} AND name IN ('arrive','next_story')`);await db.end()
  }
})
