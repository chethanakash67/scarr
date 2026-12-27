import {test} from 'node:test'
import assert from 'node:assert/strict'
import {admin,setup} from './support.mjs'

const typed=n=>Array.from({length:n},(_,i)=>[i%7?140:600,'c'])
const first='On the first morning at the tea stall I burned the milk twice and gave away six free cups of tea.'
test('writers correct a post for 30 minutes, with typed changes only',()=>setup(async({pool,add,guest})=>{
  const ann=await add('ann'),bob=await add('bob'),boss=await add('boss',admin())
  const publish=async(owner,body=first)=>'/posts/'+(await owner.as('/posts','POST',{body,keystroke_log:typed(body.length),tags:['food']},201)).id
  const path=await publish(ann),stored=async()=>(await pool.query('SELECT * FROM posts WHERE id=$1',[path.slice(7)])).rows[0]
  // Only the writer is told how long is left.
  assert.ok(Date.parse((await ann.as(path)).editable_until)>Date.now()+28*60000)
  for(const who of [guest,bob.as,boss.as])assert.equal((await who(path)).editable_until,null)
  // Two small corrections far apart need only the keys they took.
  const second=first.replace('burned','spilled').replace('six','seven')
  const change={body:second,keystroke_log:[[400,'b'],...typed(11)],tags:['food','business']}
  await guest(path,'PATCH',change,401)
  await bob.as(path,'PATCH',change,404)
  await boss.as(path,'PATCH',change,404)
  const before=await stored()
  const result=await ann.as(path,'PATCH',change)
  assert.deepEqual(Object.keys(result).sort(),['body','id','made','revision','score','tags'])
  assert.deepEqual([result.body,result.tags,result.made],[second,['food','business'],'typed'])
  const after=await stored()
  assert.equal(after.char_count,second.length)
  assert.equal(after.keystroke_log.length,before.keystroke_log.length+12)
  assert.ok(Number(after.score)>Number(before.score),'rewording raises the score')
  assert.deepEqual([after.created_at,after.tag],[before.created_at,null])
  assert.equal((await guest(path)).body,second)
  // Text that no keys account for is refused, even at the same length.
  const pasted='Quarterly growth requires synergy; leverage robust paradigms, unlock value & maximise KPIs (2026)!'
  assert.match((await ann.as(path,'PATCH',{body:pasted,keystroke_log:[],tags:[]},400)).error,/not typed here/)
  await ann.as(path,'PATCH',{body:second+' '+'x'.repeat(60),keystroke_log:typed(20),tags:[]},400)
  await ann.as(path,'PATCH',{body:'too short',keystroke_log:[],tags:[]},400)
  await ann.as(path,'PATCH',{body:second,keystroke_log:[],tags:['nonsense']},400)
  assert.equal((await stored()).body,second)
  // Changing only the tags, or only removing words, needs no typing.
  const score=(await stored()).score
  assert.deepEqual((await ann.as(path,'PATCH',{body:second,keystroke_log:[],tags:[]})).tags,[])
  assert.equal((await stored()).score,score)
  await ann.as(path,'PATCH',{body:second.replace(' twice',''),keystroke_log:[[300,'b']],tags:[]})
  const age=minutes=>pool.query("UPDATE posts SET created_at=now()-$2*interval '1 minute' WHERE id=$1",[path.slice(7),minutes])
  await age(29);await ann.as(path,'PATCH',{body:second,keystroke_log:typed(6),tags:[]})
  await age(31)
  assert.equal((await ann.as(path)).editable_until,null)
  assert.match((await ann.as(path,'PATCH',{body:first,keystroke_log:typed(99),tags:[]},403)).error,/30 minutes/)
  assert.equal((await stored()).body,second)
  await ann.as(path,'DELETE',undefined,204)
  await ann.as(path,'PATCH',change,404)
}))
test('correcting a spoken post keeps it spoken and a full typing log still fits',()=>setup(async({pool,add})=>{
  const ann=await add('ann')
  const body='I walked to the station. '.repeat(5).trim(),words=body.split(' ').length
  const {id}=await ann.as('/posts','POST',{body,keystroke_log:[],used_voice:true,voice_log:Array.from({length:words},(_,i)=>[i?400+i*30:0,1])},201)
  const next=body.replace('station','railway station')
  await ann.as('/posts/'+id,'PATCH',{body:next,keystroke_log:[],tags:[]},400)
  const result=await ann.as('/posts/'+id,'PATCH',{body:next,keystroke_log:typed(8),tags:[]})
  assert.deepEqual([result.body,result.made],[next,'spoken'])
  await pool.query(`UPDATE posts SET keystroke_log=(SELECT jsonb_agg('[100,"c"]'::jsonb) FROM generate_series(1,19999)) WHERE id=$1`,[id])
  await ann.as('/posts/'+id,'PATCH',{body,keystroke_log:[[90,'b'],[90,'b']],tags:[]})
  assert.equal((await pool.query('SELECT jsonb_array_length(keystroke_log) AS n FROM posts WHERE id=$1',[id])).rows[0].n,20000)
}))
test('suspended members are not recommended and pictures can be kept by the browser',()=>setup(async({pool,add,story,guest})=>{
  const ann=await add('ann')
  await story(ann,'w'.repeat(90))
  const listed=async()=>(await guest('/writers')).some(p=>p.id===ann.id)
  assert.equal(await listed(),true)
  await pool.query('UPDATE users SET suspended_at=now() WHERE id=$1',[ann.id])
  assert.equal(await listed(),false)
  const {rows:[u]}=await pool.query("UPDATE users SET avatar='\\xffd8ffd9',avatar_version=gen_random_uuid() WHERE id=$1 RETURNING avatar_version",[ann.id])
  const url='http://127.0.0.1:'+(process.env.PORT||4000)+'/avatars/'+ann.id+'/'
  assert.match((await fetch(url+u.avatar_version)).headers.get('cache-control'),/immutable/)
  assert.match((await fetch(url+ann.id)).headers.get('cache-control'),/no-store/)
}))
