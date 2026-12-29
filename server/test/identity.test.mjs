// Use a migrated, disposable PostgreSQL database. Build server first.
// Run: node --test test/identity.test.mjs
import 'dotenv/config'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,randomUUID} from 'node:crypto'
import jwt from 'jsonwebtoken'
import {once} from 'node:events'

test('password signup, Google linking, recovery and admin OTP moderation',async()=>{
  assert.match(new URL(process.env.DATABASE_URL).pathname,/^\/longhand_test$/,'use the disposable longhand_test database')
  const tag=randomUUID().replaceAll('-','').slice(0,12)
  const client='test.apps.googleusercontent.com'
  const gmail=tag+'@gmail.com'
  const alt=tag.slice(0,4)+'.'+tag.slice(4)+'+notes@GMAIL.COM'
  const other='g'+gmail
  const legacy='legacy'+gmail
  const outside=tag+'@example.org'
  const password='test-only-'+tag
  const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048})
  let keysOffline=true
  const sent=new Map()
  const targets=new Map()
  const admins=['scarradminone@gmail.com','scarradmintwo@gmail.com']
  const realFetch=globalThis.fetch
  Object.assign(process.env,{GOOGLE_CLIENT_ID:client,RESEND_API_KEY:'test-only',OTP_FROM:'test@example.invalid',
    ADMIN_EMAILS:' Scarr.Admin.One@gmail.com, scarradmintwo@gmail.com,',
    JWT_SECRET:randomUUID(),NODE_ENV:'test',PORT:process.env.IDENTITY_TEST_PORT||'45692',CLIENT_ORIGIN:'http://localhost:3000'})
  const api='http://127.0.0.1:'+process.env.PORT
  globalThis.fetch=async(url,init)=>{
    if(url==='https://www.googleapis.com/oauth2/v3/certs' && keysOffline){
      keysOffline=false
      throw Error('simulated connection failure')
    }
    if(url==='https://www.googleapis.com/oauth2/v3/certs')return Response.json({keys:[
      {...publicKey.export({format:'jwk'}),kid:'test',alg:'RS256',use:'sig'}
    ]})
    if(url==='https://api.resend.com/emails'){
      const data=JSON.parse(init.body)
      targets.set(init.headers['Idempotency-Key'],data.to[0])
      const [code]=data.text.match(/\b\d{6}\b/)
      assert.equal(data.subject,code+' is your Scarr code')
      assert.equal(data.html.split(code).length,2,'the designed email shows the code once')
      assert.doesNotMatch(data.html,/<(img|script|link|a)\b|undefined/)
      sent.set(init.headers['Idempotency-Key'],data.text.match(/\b\d{6}\b/)[0])
      return Response.json({id:'simulation'})
    }
    throw Error('unexpected outbound request')
  }
  const {db}=await import('../dist/db.js')
  const existing=await db.query('SELECT 1 FROM users WHERE email_key=ANY($1::text[]) UNION ALL SELECT 1 FROM email_challenges WHERE email_key=ANY($1::text[])',[admins])
  if(existing.rowCount){await db.end();throw Error('use a clean disposable test database')}
  const {listener}=await import('../dist/index.js')
  if(!listener.listening)await once(listener,'listening')
  function agent(){
    const jar=new Map()
    return async(path,data,status=200,method=data?'POST':'GET')=>{
      const r=await realFetch(api+(path.startsWith('/')?path:'/auth/'+path),{method,headers:{
        cookie:[...jar.values()].join('; '),'content-type':'application/json'
      },body:data?JSON.stringify(data):undefined})
      for(const item of r.headers.getSetCookie())jar.set(item.split('=')[0],item.split(';')[0])
      const value=r.status===204?{}:await r.json()
      assert.equal(r.status,status,path+': '+(value.error||r.status))
      return value
    }
  }
  const a=agent(),b=agent()
  // Every new account finishes with the code sent to its mailbox.
  async function join(request,data){
    const pending=await request('signup',data,202)
    assert.equal(Object.hasOwn(pending,'code'),false)
    assert.equal((await request('me')).user,null)
    assert.equal((await db.query('SELECT 1 FROM users WHERE username=$1',[data.username])).rowCount,0)
    const finish={...pending,...data,code:sent.get(pending.challenge_id)}
    await request('verify',{...finish,code:finish.code==='000000'?'111111':'000000'},400)
    return request('verify',finish)
  }
  async function google(request,email,sub,status=200,extra={}){
    const {nonce}=await request('options')
    const credential=jwt.sign({nonce,sub,email,email_verified:true,...extra},privateKey,
      {issuer:'https://accounts.google.com',audience:client,algorithm:'RS256',keyid:'test',expiresIn:'5m'})
    if(status===200 && (email===other || (email===outside && request===b))){
      assert.equal((await request('google',{credential},202)).needs_profile,true)
      assert.equal((await db.query('SELECT 1 FROM users WHERE email=$1',[email])).rowCount,0)
      const username=(email===other?'chosen_':'ext_')+tag
      const details={username,display_name:'Same Name'}
      const pending=await request('google',{credential,...details},202)
      assert.equal(targets.get(pending.challenge_id),email)
      assert.equal((await db.query('SELECT 1 FROM users WHERE email=$1',[email])).rowCount,0)
      const result=await request('verify',{...pending,...details,code:sent.get(pending.challenge_id)})
      assert.equal(result.user.username,username)
      return result
    }
    return request('google',{credential},status)
  }
  const body={display_name:'Same Name',username:'t_'+tag,password,confirm_password:password}
  try{
    const {user}=await join(a,{email:alt,...body,is_admin:true})
    assert.equal(user.is_admin,false)
    assert.equal(sent.size,1)
    // Accounts from before sign-up codes have no verified address.
    await db.query('UPDATE users SET email_verified_at=NULL WHERE id=$1',[user.id])
    await a('/admin/users',null,403)
    await a('/admin/users/'+user.id,null,403,'DELETE')
    assert.equal((await a('login',{email:gmail,password})).user.id,user.id)
    const sub='test-'+tag
    assert.match((await google(b,gmail,sub,503)).error,/could not reach Google/)
    await google(b,gmail,sub,401,{email_verified:false})
    assert.match((await google(b,gmail,sub,401,{nonce:'wrong'})).error,/different session/)
    const linked=await google(b,gmail,sub,200,{email_verified:'true'})
    assert.equal(linked.user.id,user.id)
    assert.equal((await b('me')).user.username,body.username)
    assert.equal((await a('me')).user,null)
    await a('login',{email:gmail,password},401)
    await google(b,gmail,sub+'different',409)
    const recovery=await b('forgot',{email:gmail},202)
    for(let i=0;i<50 && !sent.has(recovery.challenge_id);i++)await new Promise(r=>setTimeout(r,20))
    const changed=password+'-changed'
    const reset={...recovery,code:sent.get(recovery.challenge_id),password:changed,confirm_password:changed}
    await b('verify',{...reset,purpose:'signup'},400)
    assert.equal((await b('verify',reset)).reset,true)
    assert.equal((await a('me')).user,null)
    await a('login',{email:gmail,password},401)
    assert.equal((await a('login',{email:alt,password:changed})).user.id,user.id)
    assert.equal((await google(b,gmail,sub)).user.id,user.id)
    const first=(await google(b,other,sub+'-other')).user
    const create=await b('forgot',{email:other},202)
    for(let i=0;i<50 && !sent.has(create.challenge_id);i++)await new Promise(r=>setTimeout(r,20))
    await b('verify',{...create,...body,code:sent.get(create.challenge_id)})
    assert.equal((await a('login',{email:other,password})).user.id,first.id)
    assert.equal((await db.query('SELECT id FROM users WHERE email_key=ANY($1::text[])',[[gmail,other]])).rowCount,2)
    const old=(await db.query('INSERT INTO users(username,email,password_hash) SELECT $1,$2,password_hash FROM users WHERE id=$3 RETURNING id',
      ['old_'+tag,legacy,first.id])).rows[0]
    await a('login',{email:legacy,password})
    assert.equal((await google(b,legacy,sub+'-old')).user.id,old.id)
    assert.equal((await a('me')).user,null)
    await a('login',{email:legacy,password},401)
    const external=await google(b,outside,sub+'-outside')
    assert.equal((await google(a,outside,sub+'-outside')).user.id,external.user.id)
    await a('/admin/users',null,403)
    // Start a fresh server to exercise the same production rate limits independently.
    await new Promise(resolve=>listener.close(resolve))
    const settingsApi=await import('../dist/index.js?settings')
    if(!settingsApi.listener.listening)await once(settingsApi.listener,'listening')
    try{
      const start='/me/password/code'
      const settings='/me/settings'
      const stranger=agent()
      const signedOut=agent()
      const make={mode:'create'}
      const change={mode:'change',current_password:password}
      await signedOut(start,make,401)
      await stranger('login',{email:gmail,password:changed})
      assert.equal((await b(settings)).password_set,false)
      await b(start,change,409)
      const request=await b(start,{...make,email:gmail},202)
      assert.equal(request.purpose,'password')
      assert.equal(targets.get(request.challenge_id),outside)
      assert.equal(Object.hasOwn(request,'code'),false)
      await b(start,make,429)
      const createProof={...request,code:sent.get(request.challenge_id),password,confirm_password:password}
      const wrong=code=>code==='000000'?'111111':'000000'
      await signedOut('verify',createProof,401)
      await stranger('verify',createProof,400)
      await b('verify',{...createProof,confirm_password:'mismatch'},400)
      await b('verify',{...createProof,code:wrong(createProof.code)},400)
      await b('verify',{...createProof,purpose:'reset'},400)
      assert.equal((await b(settings)).password_set,false)
      assert.equal((await b('verify',createProof)).user.id,external.user.id)
      assert.equal((await b(settings)).password_set,true)
      assert.equal((await b(settings)).google_connected,true)
      assert.equal((await a('me')).user,null)
      await b('verify',createProof,400)
      await b(start,make,409)
      await b(start,{mode:'change'},400)
      await b(start,{mode:'change',current_password:'incorrect'},400)
      await a('login',{email:outside,password})
      const firstCode=await a(start,change,202)
      const update={...firstCode,code:sent.get(firstCode.challenge_id),password:changed,confirm_password:changed}
      await a('verify',{...update,confirm_password:'mismatch'},400)
      await a('verify',{...update,code:wrong(update.code)},400)
      await a('verify',{...update,password,confirm_password:password},400)
      await db.query("UPDATE email_challenges SET created_at=now()-interval '2 minutes' WHERE id=$1",[firstCode.challenge_id])
      const resent=await a(start,change,202)
      await a('verify',update,400)
      await a('verify',{...update,...resent,code:sent.get(resent.challenge_id)})
      assert.equal((await b('me')).user,null)
      await b('login',{email:outside,password},401)
      await b('login',{email:outside,password:changed})
      assert.equal((await google(a,outside,sub+'-outside')).user.id,external.user.id)
      assert.equal((await a(settings)).password_set,true)
      const stale=await a(start,{mode:'change',current_password:changed},202)
      await b('/auth/logout-all',{},204)
      await b('login',{email:outside,password:changed})
      await b('verify',{...stale,code:sent.get(stale.challenge_id),password,confirm_password:password},400)
      // The moderation checks below use a signed-in ordinary reader.
      await a('login',{email:outside,password:changed})
    }finally{await new Promise(resolve=>settingsApi.listener.close(resolve))}
    const fresh=await import('../dist/index.js?admin')
    if(!fresh.listener.listening)await once(fresh.listener,'listening')
    try{
      const c=agent(),d=agent(),guest=agent()
      const proof=p=>({...p,code:sent.get(p.challenge_id)})
      await guest('/admin/users',null,401)
      await c('signup',{email:'scarr.adminone+test@gmail.com',...body},400)
      const pending=await c('signup',{email:admins[0].toUpperCase(),...body,username:'admin_'+tag},202)
      assert.equal(targets.get(pending.challenge_id),admins[0])
      assert.equal(Object.hasOwn(pending,'code'),false)
      assert.equal((await c('me')).user,null)
      const registration={...body,username:'admin_'+tag,...proof(pending)}
      await c('verify',{...registration,code:registration.code==='000000'?'111111':'000000'},400)
      const {user:admin}=await c('verify',registration)
      assert.equal(admin.is_admin,true)
      const prior=jwt.sign({version:0},process.env.JWT_SECRET,{issuer:'longhand',subject:admin.id,expiresIn:'1h'})
      const oldSession=await realFetch(api+'/admin/users',{headers:{cookie:'longhand_session='+prior}})
      assert.equal(oldSession.status,401)
      await c('verify',registration,400)
      const login={email:admins[0],password}
      await guest('login',{...login,password:'wrong-pass'},401)
      const challenge=await guest('login',login,202)
      assert.equal(challenge.purpose,'login')
      assert.equal((await guest('me')).user,null)
      await guest('login',login,429)
      await guest('verify',{...proof(challenge),purpose:'google'},400)
      await guest('verify',proof(challenge))
      assert.equal((await guest('me')).user.is_admin,true)
      await guest('verify',proof(challenge),400)
      const second=await google(d,admins[1],sub+'-admin',202)
      assert.equal(targets.get(second.challenge_id),admins[1])
      assert.equal((await d('me')).user,null)
      assert.equal(second.choose_name,true)
      await d('verify',proof(second),400)
      const secondAdmin=(await d('verify',{...proof(second),username:'second_'+tag,display_name:'Same Name'})).user
      assert.equal(secondAdmin.is_admin,true)
      const passwordCode=await d('/me/password/code',{mode:'create'},202)
      assert.equal(targets.get(passwordCode.challenge_id),admins[1])
      assert.equal((await d('verify',{...proof(passwordCode),password,confirm_password:password})).user.is_admin,true)
      assert.equal((await agent()('login',{email:admins[1],password},202)).purpose,'login')
      const again=await google(agent(),admins[1],sub+'-admin',202)
      await db.query("UPDATE email_challenges SET expires_at=now()-interval '1 minute' WHERE id=$1",[again.challenge_id])
      await guest('verify',proof(again),400)
      const member=agent()
      const reader=(await join(member,{email:'reader'+gmail,...body,username:'member_'+tag})).user
      await agent()('signup',{email:'reader'+gmail,...body,username:'unused_'+tag},409)
      await agent()('signup',{email:'unused'+gmail,...body,username:'member_'+tag},409)
      // An ordinary member signs in without a code.
      const mails=sent.size
      await member('login',{email:'reader'+gmail,password})
      assert.equal(sent.size,mails)
      const row=(await c('/admin/users?q=READER'+tag)).people
      assert.deepEqual(row.map(p=>[p.id,p.email,p.suspended,p.is_admin]),[[reader.id,'reader'+gmail,false,false]])
      assert.ok((await c('/admin/summary')).members>=1)
      await member('/admin/summary',null,403)
      const suspension='/admin/users/'+reader.id+'/suspension'
      await member(suspension,null,403,'POST')
      await c('/admin/users/'+secondAdmin.id+'/suspension',{reason:'test'},400,'POST')
      await c(suspension,null,400,'POST')
      await c(suspension,{reason:'test'},204,'POST')
      await c(suspension,{reason:'test'},409,'POST')
      assert.equal((await member('me')).user,null)
      assert.match((await member('login',{email:'reader'+gmail,password},403)).error,/suspended/)
      await c(suspension,{reason:'test over'},204,'DELETE')
      assert.equal((await member('me')).user,null)
      await member('login',{email:'reader'+gmail,password})
      assert.ok((await c('/admin/users')).people.some(p=>p.id===reader.id))
      const post={body:'a'.repeat(100),keystroke_log:Array(100).fill([100,'c'])}
      const path='/posts/'+(await member('/posts',post,201)).id
      await a(path,null,404,'DELETE')
      await c(path,null,400,'DELETE')
      await c(path,{reason:'test'},204,'DELETE')
      await member(path,null,404)
      const more='/posts/'+(await member('/posts',post,201)).id
      const reply=more+'/comments/'+(await member(more+'/comments',{body:'removed by an administrator'},201)).id
      await a(reply,null,404,'DELETE')
      await c(reply,null,400,'DELETE')
      await c(reply,{reason:'test'},204,'DELETE')
      await d(more+'/comments',{body:'reply'},201)
      await d(more+'/like',{})
      await d('/users/'+reader.username+'/follow',{})
      await d('/admin/users/'+reader.id,{reason:'test'},204,'DELETE')
      assert.equal((await member('me')).user,null)
      await member(more,null,404)
      assert.equal((await d('me')).user.following_count,0)
      await c('/admin/users/'+secondAdmin.id,{reason:'test'},204,'DELETE')
      assert.equal((await d('me')).user,null)
      delete process.env.RESEND_API_KEY
      await c('/me/password/code',{mode:'change',current_password:password},503)
      await agent()('login',login,503)
      const noMail=agent()
      assert.match((await google(noMail,admins[0],sub+'-nomail',503)).error,/Admin sign-in requires an email code/)
      assert.equal((await noMail('me')).user,null)
      await agent()('login',{email:gmail,password:changed})
    }finally{await new Promise(resolve=>fresh.listener.close(resolve))}
    process.env.RESEND_API_KEY='test-only'
    const last=await import('../dist/index.js?limits')
    if(!last.listener.listening)await once(last.listener,'listening')
    try{
      // Google identifies a person by subject, so a changed address still signs in.
      const moved=await google(agent(),'moved-'+outside,sub+'-outside')
      assert.equal(moved.user.id,external.user.id)
      await google(agent(),admins[0],sub+'-outside',202)
      // Codes are capped per mailbox whichever address the requests come from.
      const later=()=>db.query("UPDATE email_challenges SET created_at=now()-interval '2 minutes' WHERE email_key=$1 AND purpose='reset'",[other])
      for(let i=0;i<5;i++){await agent()('forgot',{email:other},202);await later()}
      assert.match((await agent()('forgot',{email:other},429)).error,/hour/)
      await db.query("UPDATE email_challenges SET window_started_at=now()-interval '61 minutes' WHERE email_key=$1",[other])
      await agent()('forgot',{email:other},202)
      // Each reason has its own answer, so the site can offer the right next step.
      const unknown='nobody'+gmail,visitor=agent()
      assert.equal((await visitor('login',{email:unknown,password},404)).code,'no_account')
      assert.equal((await visitor('forgot',{email:unknown},404)).code,'no_account')
      assert.equal((await visitor('login',{email:legacy,password:'wrong-pass'},401)).code,'wrong_password')
      // A member who only uses Google changes their password to get a first one.
      await db.query('UPDATE users SET password_hash=NULL WHERE email_key=$1',[legacy])
      assert.equal((await visitor('login',{email:legacy,password},401)).code,'wrong_password')
      assert.equal((await visitor('signup',{email:legacy,...body,username:'again_'+tag},409)).code,'account_exists')
      const mails=sent.size
      const first=await visitor('forgot',{email:legacy.toUpperCase()},202)
      assert.equal(sent.size,mails+1)
      assert.equal(targets.get(first.challenge_id),legacy)
      await visitor('verify',{...first,code:sent.get(first.challenge_id),password,confirm_password:password})
      await visitor('login',{email:legacy,password})
      const now=await visitor('/me/settings')
      assert.deepEqual([now.password_set,now.google_connected],[true,true])
    }finally{last.listener.close()}
  }finally{
    globalThis.fetch=realFetch
    if(listener.listening)listener.close()
    const emails=[gmail,other,legacy,outside,'reader'+gmail,...admins]
    await db.query('DELETE FROM email_challenges WHERE email_key=ANY($1::text[])',[emails])
    await db.query('DELETE FROM users WHERE email_key=ANY($1::text[])',[emails])
    await db.end()
  }
})
