import express,{type Express,type RequestHandler,type Response} from 'express'
import {createHmac,randomBytes,randomInt,randomUUID,timingSafeEqual} from 'node:crypto'
import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import {z} from 'zod'
import type {PoolClient} from 'pg'
import {isAdminKey,mailbox} from './admin.js'
import {db} from './db.js'
import {names} from './profiles.js'
import {emailSchema,emailReady,sendCode,verifyGoogle,GoogleKeyError,GoogleNonceError,type Purpose} from './providers.js'

type Account={id:string,username:string,session_version:number}
type Config={secret:string,secure:boolean,limit:RequestHandler,signedIn:RequestHandler,passwordLimit:RequestHandler,session:(res:Response,u:Account,adminVerified?:boolean)=>Promise<void>}
const password=z.string().min(8,'use at least eight characters').max(72)
  .refine(s=>Buffer.byteLength(s)<=72 && s.isWellFormed(),'password must fit in 72 bytes')
const login=z.object({email:emailSchema,password})
const confirm=z.object({
  password,confirm_password:z.string()
}).refine(x=>x.password===x.confirm_password,'passwords do not match')
const proof=z.object({
  challenge_id:z.uuid(),code:z.string().regex(/^\d{6}$/,'enter your six-digit code'),
  purpose:z.enum(['login','signup','reset','google','password'])
})
const hashCode=(secret:string,id:string,purpose:Purpose,code:string)=>
  createHmac('sha256',secret).update(['longhand-email-v1',id,purpose,code].join(':')).digest()
const unavailable='email verification is not configured. please contact the site owner.'
const invalid='that code is invalid or expired. request a new code if needed.'
const conflict='this sign-in method is already connected to another account.'
const usernameTaken='that username is taken. choose another.'
// The website offers the next step from these codes, so it never has to read the wording.
const accountExists={code:'account_exists',error:'An account already exists with this email. Sign in, or change your password if you forgot it.'}
const noAccount={code:'no_account',error:'No account exists with this email. Sign up to create one.'}
const wrongPassword={code:'wrong_password',error:'Email or password is incorrect.'}
const hourlyCodes=5
const small=express.json({limit:'12kb'})
const googleCookie='longhand_google'
const googleId=()=>process.env.GOOGLE_CLIENT_ID?.trim()||null

function consumeGoogle(res:Response,secure:boolean){
  res.clearCookie(googleCookie,{httpOnly:true,secure,sameSite:'lax',path:'/'})
}

export async function issue(res:Response,secret:string,email:string,purpose:Purpose,sub?:string,boundUser?:Account,googleSecure?:boolean,choose_name=false){
  if(!emailReady()){
    const admin=purpose!=='password' && isAdminKey(email)
    res.status(503).json({error:admin
      ?'Admin sign-in requires an email code. Email delivery has not been set up on this server.'
      :unavailable})
    return
  }
  const id=randomUUID()
  const code=randomInt(1000000).toString().padStart(6,'0')
  const mac=hashCode(secret,id,purpose,code)
  // These codes work only for the member who asked, while their session is the current one.
  const bound=purpose==='password' || purpose==='delete'
  await db.query("DELETE FROM email_challenges WHERE expires_at<now()-interval '1 hour'")
  const created=await db.query(`
    INSERT INTO email_challenges (id,email,purpose,google_sub,mac,login_user,login_version,password_user,password_version)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
    ON CONFLICT (email_key,purpose) DO UPDATE SET
      id=EXCLUDED.id, email=EXCLUDED.email, google_sub=EXCLUDED.google_sub,mac=EXCLUDED.mac,
      login_user=EXCLUDED.login_user,login_version=EXCLUDED.login_version,
      password_user=EXCLUDED.password_user,password_version=EXCLUDED.password_version,
      attempts=0,created_at=now(),expires_at=EXCLUDED.expires_at,
      sends=CASE WHEN email_challenges.window_started_at<=now()-interval '1 hour' THEN 1 ELSE email_challenges.sends+1 END,
      window_started_at=CASE WHEN email_challenges.window_started_at<=now()-interval '1 hour' THEN now() ELSE email_challenges.window_started_at END
    WHERE email_challenges.created_at<=now()-interval '60 seconds'
      AND (email_challenges.sends<$10 OR email_challenges.window_started_at<=now()-interval '1 hour') RETURNING id`,
    [id,email,purpose,sub??null,mac,
      purpose==='login'?boundUser?.id:null,purpose==='login'?boundUser?.session_version:null,
      bound?boundUser?.id:null,bound?boundUser?.session_version:null,hourlyCodes])
  if(!created.rowCount){
    const {rows:[last]}=await db.query('SELECT sends FROM email_challenges WHERE email_key=longhand_email_key($1) AND purpose=$2',[email,purpose])
    res.status(429).json({error:last?.sends>=hourlyCodes?'too many codes requested for this address. try again in an hour.':'wait one minute before requesting another code'})
    return
  }
  const reply={challenge_id:id,purpose,expires_in:600,choose_name}
  // Never return a code or log mail content.
  try {await sendCode(email,purpose,code,id)}
  catch {
    await db.query('DELETE FROM email_challenges WHERE id=$1',[id])
    res.status(503).json({error:'could not send the code. check your email address and try again.'})
    return
  }
  if(purpose==='google' && googleSecure!==undefined)consumeGoogle(res,googleSecure)
  res.status(202).json(reply)
}

/** Checks a code that confirms deleting an account. Five wrong ones end it. */
export async function codeMatches(secret:string,id:string,code:string,uid:string,version:number){
  const {rows:[row]}=await db.query(`UPDATE email_challenges SET attempts=attempts+1 WHERE id=$1 AND purpose='delete'
    AND password_user=$2 AND password_version=$3 AND expires_at>clock_timestamp() AND attempts<5 RETURNING mac`,[id,uid,version])
  return !!row && timingSafeEqual(row.mac,hashCode(secret,id,'delete',code))
}

// Serialize identity changes for one mailbox, including simultaneous Google and
// password signups. PostgreSQL unique constraints remain the final safeguard.
async function lock(c:PoolClient,email:string){
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended(longhand_email_key($1),0))',[email])
}
async function account(c:PoolClient,email:string){
  return (await c.query('SELECT id,username,session_version,password_hash,google_sub,email_verified_at FROM users WHERE email_key=longhand_email_key($1) FOR UPDATE',[email])).rows[0]
}
async function usernameFree(username:string,email:string){
  return !(await db.query('SELECT 1 FROM users WHERE username=$1 AND email_key<>longhand_email_key($2)',[username,email])).rowCount
}
// Pass profile details only after the new member has proved mailbox ownership.
async function googleAccount(c:PoolClient,email:string,sub:string,body?:unknown):Promise<Account|null>{
  const current=await account(c,email)
  // Google's subject is permanent. The address attached to it can change.
  const linked=(await c.query('SELECT id,username,session_version,email_key FROM users WHERE google_sub=$1 FOR UPDATE',[sub])).rows[0]
  if(linked){
    const switchesAdmin=linked.email_key!==email && (isAdminKey(linked.email_key) || isAdminKey(email))
    return switchesAdmin?null:linked
  }
  if(current){
    if(current.google_sub)return null
    // A pre-upgrade password was never email-verified. Keep its original posts
    // but retire the unverified password and sessions upon verified Google linking.
    const {rows}=await c.query(`UPDATE users SET google_sub=$2,
      password_hash=CASE WHEN email_verified_at IS NULL THEN NULL ELSE password_hash END,
      session_version=session_version+CASE WHEN email_verified_at IS NULL THEN 1 ELSE 0 END,
      email_verified_at=COALESCE(email_verified_at,now())
      WHERE id=$1 RETURNING id,username,session_version`,[current.id,sub])
    return rows[0]
  }
  if(body===undefined)return null
  const person=names.parse(body)
  return (await c.query(`INSERT INTO users(username,email,google_sub,email_verified_at,display_name)
    VALUES($1,$2,$3,now(),$4) RETURNING id,username,session_version`,[person.username,email,sub,person.display_name])).rows[0]
}

export async function identity(app:Express,{secret,secure,limit,session,signedIn,passwordLimit}:Config){
  app.get('/auth/options',(_req,res)=>{
    const client_id=googleId()
    const nonce=client_id?randomBytes(32).toString('base64url'):null
    if(nonce){
      const challenge=jwt.sign({nonce},secret,{expiresIn:'10m',issuer:'longhand-google-init',algorithm:'HS256'})
      res.cookie(googleCookie,challenge,{maxAge:600000,httpOnly:true,secure,sameSite:'lax',path:'/'})
    }
    res.json({client_id,nonce,email_ready:emailReady()})
  })
  app.post('/auth/login',limit,small,async(req,res)=>{
    const data=login.parse(req.body)
    const {rows:[u]}=await db.query('SELECT id,username,password_hash,session_version,email_key FROM users WHERE email_key=longhand_email_key($1)',[data.email])
    if(!u){res.status(404).json(noAccount);return}
    // A member who only uses Google has no password yet. Changing it creates the first one.
    if(!u.password_hash || !await bcrypt.compare(data.password,u.password_hash)){res.status(401).json(wrongPassword);return}
    if(isAdminKey(u.email_key)){
      if(data.email!==u.email_key){res.status(400).json({error:'use your primary Gmail address'});return}
      await issue(res,secret,u.email_key,'login',undefined,u)
      return
    }
    await session(res,u)
  })
  app.post('/auth/signup',limit,small,async(req,res)=>{
    const {email}=z.object({email:emailSchema}).parse(req.body)
    const {alias}=await mailbox(email)
    if(alias){res.status(400).json({error:'use your primary Gmail address'});return}
    const person=names.parse(req.body)
    // Check everything before sending mail. The account is created by /auth/verify.
    confirm.parse(req.body)
    const existing=await db.query('SELECT 1 FROM users WHERE email_key=longhand_email_key($1)',[email])
    if(existing.rowCount){res.status(409).json(accountExists);return}
    if(!await usernameFree(person.username,email)){res.status(409).json({error:usernameTaken});return}
    await issue(res,secret,email,'signup')
  })
  app.post('/me/password/code',signedIn,passwordLimit,small,async(req,res)=>{
    const {mode,current_password}=z.object({
      mode:z.enum(['create','change']),current_password:password.optional()
    }).parse(req.body)
    const {rows:[user]}=await db.query(`SELECT id,email,email_key,password_hash,session_version
      FROM users WHERE id=$1 AND session_version=$2`,[res.locals.uid,res.locals.sessionVersion])
    if(!user){res.status(401).json({error:'Please sign in again.'});return}
    if((mode==='change')!==!!user.password_hash){
      res.status(409).json({error:'Your sign-in methods changed. Check the form and try again.'});return
    }
    if(user.password_hash && (!current_password || !await bcrypt.compare(current_password,user.password_hash))){
      res.status(400).json({error:'Check your current password and try again.'});return
    }
    await issue(res,secret,isAdminKey(user.email_key)?user.email_key:user.email,'password',undefined,user)
  })
  app.post('/auth/forgot',limit,small,async(req,res)=>{
    const {email}=z.object({email:emailSchema}).parse(req.body)
    const {rows:[user]}=await db.query('SELECT email,email_key FROM users WHERE email_key=longhand_email_key($1)',[email])
    if(!user){res.status(404).json(noAccount);return}
    // Only ever write to the address on file.
    await issue(res,secret,isAdminKey(user.email_key)?user.email_key:user.email,'reset')
  })
  app.post('/auth/google',limit,small,async(req,res)=>{
    const clientId=googleId()
    if(!clientId){res.status(503).json({error:'Google sign-in is not configured'});return}
    const {credential}=z.object({credential:z.string().min(20).max(9000)}).parse(req.body)
    let nonce:string
    try{
      const init=jwt.verify(req.cookies[googleCookie],secret,{issuer:'longhand-google-init',algorithms:['HS256']})
      nonce=z.object({nonce:z.string().min(32)}).parse(init).nonce
    }catch{
      res.status(401).json({error:'Your Google sign-in session is missing or expired. Allow site cookies and reload Scarr.'})
      return
    }
    let google
    try{
      google=await verifyGoogle(credential,clientId,nonce)
    }catch(e){
      if(e instanceof GoogleKeyError){
        console.warn('Scarr could not load Google signing keys',e.message)
        res.status(503).json({error:'Scarr could not reach Google to verify sign-in. Please try again shortly.'})
        return
      }
      if(e instanceof GoogleNonceError){
        res.status(401).json({error:'This Google sign-in belongs to a different session. Reload Scarr and try again.'})
        return
      }
      // Report only the failure category, never tokens, claims, or email addresses.
      const reason=e instanceof z.ZodError?'invalid claims':e instanceof jwt.TokenExpiredError?'expired token':'invalid token'
      console.warn('Scarr rejected Google sign-in',reason)
      res.status(401).json({error:'Google could not verify this credential. Reload Scarr and choose your account again.'})
      return
    }
    const {email,sub,authoritative}=google
    const {admin,alias}=await mailbox(email)
    if(alias){res.status(400).json({error:'use your primary Gmail address'});return}
    const known=await db.query('SELECT google_sub=$2 AS linked FROM users WHERE google_sub=$2 OR email_key=longhand_email_key($1)',[email,sub])
    if(admin){await issue(res,secret,email,'google',sub,undefined,secure,!known.rowCount);return}
    // Keep the signed nonce live for the second submission. Verify the credential again.
    if(!known.rowCount){
      if(req.body.username===undefined && req.body.display_name===undefined){
        res.status(202).json({needs_profile:true});return
      }
      // Every new account confirms its mailbox with a code, including Google ones.
      const person=names.parse(req.body)
      if(!await usernameFree(person.username,email)){res.status(409).json({error:usernameTaken});return}
      await issue(res,secret,email,'google',sub,undefined,secure,true)
      return
    }
    const c=await db.connect()
    try{
      await c.query('BEGIN')
      await lock(c,email)
      // Google can authenticate an external address by subject. Require
      // separate proof only to merge with an existing, unlinked password profile.
      if(!authoritative && !known.rows.some(row=>row.linked)){
        const existing=await account(c,email)
        if(existing && !existing.google_sub){
          await c.query('ROLLBACK')
          await issue(res,secret,email,'google',sub,undefined,secure)
          return
        }
      }
      const user=await googleAccount(c,email,sub)
      if(!user){await c.query('ROLLBACK');res.status(409).json({error:conflict});return}
      await c.query("DELETE FROM email_challenges WHERE email_key=longhand_email_key($1) AND purpose='google'",[email])
      await c.query('COMMIT')
      consumeGoogle(res,secure)
      await session(res,user)
    }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
  })

  app.post('/auth/verify',limit,small,async(req,res)=>{
    const {challenge_id:id,code,purpose}=proof.parse(req.body)
    if(purpose==='password' && !res.locals.uid){res.status(401).json({error:'Please sign in again.'});return}
    const data=purpose==='signup'||purpose==='reset'||purpose==='password'?confirm.parse(req.body):null
    const c=await db.connect()
    try{
      await c.query('BEGIN')
      const reject=async(status:number,error:string)=>{
        await c.query('ROLLBACK')
        res.status(status).json({error})
      }
      const {rows:[found]}=await c.query('SELECT email FROM email_challenges WHERE id=$1 AND purpose=$2',[id,purpose])
      if(!found){await reject(400,invalid);return}
      await lock(c,found.email)
      const {rows:[row]}=await c.query(`SELECT * FROM email_challenges WHERE id=$1 AND purpose=$2
        AND expires_at>clock_timestamp() AND attempts<5 FOR UPDATE`,[id,purpose])
      if(!row){await reject(400,invalid);return}
      if(purpose==='password' && (row.password_user!==res.locals.uid || row.password_version!==res.locals.sessionVersion)){
        await reject(400,invalid);return
      }
      if(!timingSafeEqual(row.mac,hashCode(secret,id,purpose,code))){
        await c.query('UPDATE email_challenges SET attempts=attempts+1 WHERE id=$1',[id])
        await c.query('COMMIT')
        res.status(400).json({error:invalid})
        return
      }
      const current=await account(c,row.email)
      let user:Account|null
      const admin=isAdminKey(row.email_key)
      if(admin && row.email!==row.email_key && purpose!=='reset'){await reject(400,invalid);return}
      if(purpose==='login'){
        if(!admin || !current?.password_hash || current.id!==row.login_user || current.session_version!==row.login_version){
          await reject(400,invalid);return
        }
        await c.query('UPDATE users SET email_verified_at=COALESCE(email_verified_at,now()) WHERE id=$1',[current.id])
        user=current
      }else if(!data){
        user=await googleAccount(c,row.email,row.google_sub,req.body)
        if(!user){await reject(409,conflict);return}
      }else{
        if(purpose==='password'){
          if(!current || current.id!==row.password_user || current.session_version!==row.password_version){
            await reject(400,invalid);return
          }
          if(current.password_hash && await bcrypt.compare(data.password,current.password_hash)){
            await reject(400,'Choose a different new password.');return
          }
        }
        if(purpose==='reset' && !current){await reject(400,invalid);return}
        if(purpose==='signup' && current){
          await c.query('DELETE FROM email_challenges WHERE id=$1',[id])
          await c.query('COMMIT')
          res.status(409).json(accountExists)
          return
        }
        const hash=await bcrypt.hash(data.password,12)
        if(current){
          user=(await c.query(`UPDATE users SET password_hash=$2,email_verified_at=COALESCE(email_verified_at,now()),
            session_version=session_version+1 WHERE id=$1 RETURNING id,username,session_version`,[current.id,hash])).rows[0]
        }else{
          const person=names.parse(req.body)
          user=(await c.query(`INSERT INTO users(username,email,password_hash,email_verified_at,display_name)
            VALUES($1,$2,$3,now(),$4) ON CONFLICT(username) DO NOTHING RETURNING id,username,session_version`,
            [person.username,row.email,hash,person.display_name])).rows[0]
          if(!user){await reject(409,'that username is taken. choose another and reuse this code.');return}
        }
      }
      await c.query('DELETE FROM email_challenges WHERE email_key=$1',[row.email_key])
      await c.query('COMMIT')
      if(purpose==='reset'){res.json({reset:true});return}
      await session(res,user!,admin)
    }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
  })
}
