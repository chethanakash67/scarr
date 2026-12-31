import {test} from 'node:test'
import assert from 'node:assert/strict'
import bcrypt from 'bcrypt'
import {admin,setup,publicPages} from './support.mjs'

const password='correct horse',words=' I packed one bag, left the keys on the table and took the first bus out of town.'
const hash=await bcrypt.hash(password,4)

test('an account can wait 30 days before it is deleted, and signing in offers to keep it',()=>setup(async({pool,t,add,story,guest})=>{
  const mail=t+'ann@example.invalid',ann=await add('ann',mail,hash),bob=await add('bob')
  await pool.query('DELETE FROM users WHERE email_key=longhand_email_key($1)',[admin()])
  const chief=await add('boss',admin())
  const [seen,gone,hidden]=[await story(ann,t+' seen'+words),await story(ann,t+' gone'+words),await story(ann,t+' hidden'+words)]
  const theirs=await story(bob,t+' theirs'+words)
  await ann.as('/posts/'+seen+'/pin','POST',undefined,204);await ann.as('/posts/'+gone,'DELETE',undefined,204)
  await chief.as('/admin/posts/'+hidden+'/hidden','POST',{reason:'to check'},204)
  const said=await ann.as('/posts/'+theirs+'/comments','POST',{body:'me too'},201)
  await ann.as('/posts/'+theirs+'/like','POST');await ann.as('/users/'+bob.name+'/follow','POST')
  const before=await guest('/users/'+ann.name)
  await ann.as('/me','DELETE',{username:ann.name,password:'wrong horse',when:'later'},400)
  await ann.as('/me','DELETE',{username:ann.name,password,when:'someday'},400)
  const {until}=await ann.as('/me','DELETE',{username:ann.name,password,when:'later'},200)
  assert.ok(Math.abs(Date.parse(until)-Date.now()-30*86400000)<120000)
  await ann.as('/me/insights','GET',undefined,401)

  // To everyone else the account is gone, wherever it was named.
  await guest('/users/'+ann.name,'GET',undefined,404);await guest('/posts/'+seen,'GET',undefined,404)
  await bob.as('/users/'+ann.name+'/follow','POST',undefined,404);await bob.as('/accounts/'+ann.id+'/appreciation','POST',undefined,404)
  const world=JSON.stringify([await guest('/posts?q='+t),await guest('/people?q='+t),await guest('/search?q='+t),await guest('/posts/'+theirs+'/comments'),await guest('/users/'+bob.name+'/followers'),
    (await guest('/users/'+bob.name)).user.follower_count,await bob.as('/me/notifications'),await publicPages(guest)])
  assert.ok(!world.includes(ann.name) && !world.includes(ann.id));assert.match(world,/"people":\[\],"next_cursor":null\},0,/)
  assert.equal((await chief.as('/admin/users?q='+ann.name)).people[0].delete_after,until)
  // Restoring a hidden story must not show it before its writer is back.
  await chief.as('/admin/posts/'+hidden+'/hidden','DELETE',{reason:'fine'},204);await guest('/posts/'+hidden,'GET',undefined,404)

  // Signing in proves who they are, but only choosing to stay brings the account back.
  await guest('/auth/login','POST',{email:mail,password:'wrong horse'},401)
  const visitor=(await import('./support.mjs')).agent()
  const {leaving}=await visitor('/auth/login','POST',{email:mail,password},202)
  assert.equal(leaving.until,until)
  await visitor('/me/insights','GET',undefined,401);await guest('/posts/'+seen,'GET',undefined,404)
  await visitor('/auth/keep','POST',{keep:leaving.keep+'x'},401);await visitor('/auth/keep','POST',{keep:ann.cookie.split('=')[1]},401)
  assert.equal((await visitor('/auth/keep','POST',{keep:leaving.keep})).user.username,ann.name)
  await visitor('/auth/keep','POST',{keep:leaving.keep},409)
  const after=await guest('/users/'+ann.name)
  assert.deepEqual(after.posts.map(p=>p.id).sort(),[seen,hidden].sort());assert.ok(after.posts[0].pinned_at)
  assert.deepEqual({...after.user,post_count:0},{...before.user,post_count:0})
  await guest('/posts/'+gone,'GET',undefined,404)
  assert.equal((await guest('/posts/'+theirs+'/comments')).comments[0].id,said.id)
  assert.equal((await visitor('/auth/me')).user.username,ann.name)
}))

test('waiting accounts are deleted when their day comes, once, and never before',()=>setup(async({pool,t,add,story})=>{
  const {removeLeavers}=await import('../dist/leaving.js'),{db}=await import('../dist/db.js')
  const due=await add('due',t+'due@example.invalid',hash),early=await add('early',t+'early@example.invalid',hash),now=await add('now',t+'now@example.invalid',hash)
  await story(due,t+words)
  for(const who of [due,early])await who.as('/me','DELETE',{username:who.name,password,when:'later'},200)
  await pool.query("UPDATE users SET delete_after=now()-interval '1 minute' WHERE id=$1",[due.id])
  await Promise.all([removeLeavers(),removeLeavers()])
  const left=async()=>(await pool.query('SELECT username FROM users WHERE id=ANY($1::uuid[]) ORDER BY 1',[[due.id,early.id,now.id]])).rows.map(r=>r.username)
  assert.deepEqual(await left(),[early.name,now.name])
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM posts WHERE user_id=$1',[due.id])).rows[0].n,0)
  // Deleting at once is still there, also for pages opened before there was a choice.
  await now.as('/me','DELETE',{username:now.name,password},204)
  assert.deepEqual(await left(),[early.name])
  await db.end()
}))
