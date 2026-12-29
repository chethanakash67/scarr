import test from 'node:test'
import assert from 'node:assert/strict'
import {setup} from './support.mjs'

const pad=' and then the evening went on as it always does, slowly and without any fuss at all.'
test('stories are found by their words, tags and kind, best match first',()=>setup(async({pool,t,add,story,guest})=>{
  const w=await add('w'),r=await add('r')
  const find=async(q,extra='',who=guest)=>(await who('/search?q='+encodeURIComponent(q)+extra)).stories.map(s=>s.id)
  const phrase=await story(w,'My '+t+' Broken Umbrella story'+pad)
  const apart=await story(w,'The umbrella was not broken, only '+t+' old'+pad)
  const tagged=await story(w,t+' nothing else to see'+pad,'travel')
  assert.deepEqual(await find(t+' broken umbrella'),[phrase,apart])
  assert.deepEqual(new Set(await find('BROKEN '+t.toUpperCase())),new Set([phrase,apart]))
  assert.deepEqual(await find(t+' travel'),[tagged])
  assert.deepEqual(await find(t+' #travel'),[tagged])
  await pool.query("UPDATE posts SET experience_type='failure' WHERE id=$1",[apart])
  assert.deepEqual(await find(t+' failure'),[apart])
  assert.deepEqual(await find(t,'&type=failure'),[apart])
  assert.deepEqual(await find(t,'&tag=travel'),[tagged])
  assert.deepEqual(await find(t,'&tag=travel&type=failure'),[])
  assert.deepEqual(await find(t+' zebra'),[])
  // Any script, accents, emoji, and signs that mean something to a database.
  for(const [body,q] of [['स्टेशन पर बहुत बारिश थी','बारिश'],['నాకు ఆ రోజు గుర్తుంది','రోజు'],['A café in ÉCOLE street','école'],['the 🚂 whistle blew','🚂'],['100% sure_thing \\ done','100%'],['100% sure_thing \\ done','sure_'],['100% sure_thing \\ done','\\'],["it's <b>bold</b> & 'quoted'","<b>bold</b> & 'quoted'"]]){
    const id=await story(w,t+' '+body+pad);assert.deepEqual(await find(t+' '+q),[id],q);await pool.query('DELETE FROM posts WHERE id=$1',[id])
  }
  assert.deepEqual(await find(t+' %'),[]);assert.deepEqual(await find(t+"' OR 1=1 --"),[])
  await guest('/search?q=','GET',undefined,400);await guest('/search','GET',undefined,400)
  await guest('/search?q='+'x'.repeat(101),'GET',undefined,400);await guest('/search?q=x&type=boring','GET',undefined,400);await guest('/search?q=x&cursor=zz','GET',undefined,400)
  const [hit]=(await guest('/search?q='+t+'%20umbrella')).stories
  assert.match(hit.excerpt,/umbrella/i);assert.ok(!('body' in hit) && !('score' in hit) && !('keystroke_log' in hit))
  // Private, removed, hidden and blocked writing stays out.
  await w.as('/me/draft','PUT',{base:0,draft:{body:t+' secretdraft',did:'d',last:0,clock:{a:1},used_voice:false,keystroke_log:[]}})
  assert.deepEqual(await find(t+' secretdraft'),[])
  await w.as('/posts/'+tagged,'DELETE',undefined,204)
  await pool.query('UPDATE posts SET deleted_at=now(),hidden_at=now() WHERE id=$1',[apart])
  assert.deepEqual(await find(t),[phrase])
  await w.as('/accounts/'+r.id+'/block','POST',undefined,204)
  assert.deepEqual(await find(t,'',r.as),[]);assert.deepEqual(await find(t),[phrase])
}))
test('results come in pages without gaps or repeats, and long lists use the index',()=>setup(async({pool,t,add,guest})=>{
  const w=await add('w')
  await pool.query(`INSERT INTO posts(user_id,body,char_count,score,score_breakdown,keystroke_log,tags,created_at)
    SELECT $1,b,char_length(b),0,'{}','[]',CASE WHEN i%3=0 THEN ARRAY['travel'] ELSE '{}'::text[] END,now()-(i%7)*interval '1 minute'
    FROM (SELECT i,$2||' travel '||repeat('word'||i||' ',12)||i AS b FROM generate_series(1,34) i) x`,[w.id,t])
  const seen=[];let cursor=null
  do{const page=await guest('/search?q='+t+'%20travel'+(cursor?'&cursor='+cursor:''));assert.ok(page.stories.length<=10);seen.push(...page.stories);cursor=page.next_cursor}while(cursor)
  assert.equal(seen.length,34);assert.equal(new Set(seen.map(s=>s.id)).size,34)
  // The tagged ones match twice, so they lead, each group newest first.
  const flags=seen.map(s=>s.tags.length);assert.deepEqual(flags,[...flags].sort((a,b)=>b-a))
  assert.equal((await pool.query("SELECT 1 FROM pg_indexes WHERE indexname='posts_words'")).rowCount,1)
}))
