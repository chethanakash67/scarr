import {profile,social} from './social.js'
import {writing} from './writing.js'
import {profiles} from './profiles.js'
import 'dotenv/config'
import express, {type RequestHandler, type ErrorRequestHandler, type Request, type Response} from 'express'
import {rateLimit} from 'express-rate-limit'
import helmet from 'helmet'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import jwt from 'jsonwebtoken'
import {adminKeys,isAdminKey} from './admin.js'
import {identity} from './identity.js'
import {z} from 'zod'
import {db,fold,hasBlocked,unblocked} from './db.js'
import {isIP} from 'node:net'
import {openReports,removeAccount,safety} from './safety.js'
import {notifications} from './notifications.js'
import {inOrder,tagKeys,tagsFit,tagsMatching} from './tags.js'
import {scorePost} from './score.js'
import {added} from './edits.js'
import {comments} from './comments.js'

const env = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CLIENT_ORIGIN: z.url().transform(s=>new URL(s).origin),
  JWT_SECRET: z.string().min(32),
  API_HOST: z.string().min(1).default(process.env.NODE_ENV==='test'?'127.0.0.1':'0.0.0.0'),
  TRUST_LOOPBACK_PROXY:z.enum(['true','false']).optional(),
  COOKIE_SECURE: z.enum(['true','false']).optional()
}).parse(process.env)
const app=express()
if(env.TRUST_LOOPBACK_PROXY==='true'){
  app.set('trust proxy','loopback')
  // The website sends the visitor's address by itself. X-Forwarded-For also collects
  // the addresses of proxies on the way, which every visitor would share.
  app.use((req,_res,next)=>{
    const visitor=req.headers['x-scarr-visitor']
    if(typeof visitor==='string' && isIP(visitor) && /^(127\.|::1$|::ffff:127\.)/.test(req.socket.remoteAddress??''))req.headers['x-forwarded-for']=visitor
    next()
  })
}
const cookie='longhand_session'
const cookieOptions = {
  httpOnly:true, sameSite:'lax' as const, path:'/',
  secure:env.COOKIE_SECURE ? env.COOKIE_SECURE==='true' : process.env.NODE_ENV==='production'
}
const id = z.uuid()
const username = z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,24}$/, 'use 3–24 letters, numbers or underscores')
const written={
  body:z.string().trim().refine(s=>s.isWellFormed() && !s.includes('\0') && [...s].length>=80 && [...s].length<=5000,
    'write between 80 and 5000 characters'),
  keystroke_log:z.array(z.tuple([z.number().int().nonnegative(),z.enum(['c','s','b','d','n','p','f','g'])])).max(20000),
  tags:z.array(z.enum(tagKeys,'choose tags from the list')).max(3,'choose one topic and one detail').refine(tagsFit,'choose one topic and one detail that goes with it. if you can’t, reload the page.').transform(inOrder).default([])
}
const typedKeys=(log:readonly (readonly [number,string])[])=>log.filter(([,t])=>t==='c'||t==='s'||t==='n').length
const bodySchema=z.object({
  ...written,
  used_voice:z.boolean().default(false),
  // Pause lengths and word counts from dictation. Drafts from before this have none.
  voice_log:z.array(z.tuple([z.number().int().nonnegative(),z.number().int().positive().max(200)])).max(6000).default([]),
  // Pages opened before tags could be combined still send one.
  tag:z.enum(tagKeys,'choose tags from the list').nullish(),
  submission_id:z.uuid().optional()
}).refine(x=>x.used_voice || x.keystroke_log.some(([,t])=>t==='c'||t==='s'||t==='n'),'missing typing history')
  // Every typed character leaves an event, so pasted text has too few. A full log cannot tell.
  .refine(x=>x.used_voice || x.keystroke_log.length>=20000
    || typedKeys(x.keystroke_log)>=Math.floor([...x.body].length*.95),
    'this text was not typed here. type it out or use the mic.')

app.use(helmet(),cors({origin:env.CLIENT_ORIGIN,credentials:true}),cookieParser())
// In development a phone reaches the site by the computer's address. Accept a request
// when its origin is the very host it was sent to. Production allows one exact origin.
const sameSite=(req:Request)=>process.env.NODE_ENV!=='production' && !!req.headers['x-forwarded-host']
  && req.headers.origin==='http://'+req.headers['x-forwarded-host']
app.use(async(req,res,next)=>{
  res.set('Cache-Control','private, no-store')
  if (!['GET','HEAD','OPTIONS'].includes(req.method) && req.headers.origin && req.headers.origin!==env.CLIENT_ORIGIN && !sameSite(req)) {
    res.status(403).json({error:'unrecognized origin'})
    return
  }
  let candidate:{sub:string,version:number,adminOtp:boolean}|undefined
  const token=req.cookies[cookie]
  if(token){
    try {
      const claims=jwt.verify(token,env.JWT_SECRET,{algorithms:['HS256'],issuer:'longhand'})
      candidate=z.object({sub:id,version:z.number().int().nonnegative().default(0),adminOtp:z.boolean().default(false)}).parse(claims)
    } catch { /* Invalid sessions are guests. Existing cookies start at version zero. */ }
  }
  if(candidate){
    const {rows:[account]}=await db.query('SELECT email_key,email_verified_at,needs_username FROM users WHERE id=$1 AND session_version=$2 AND suspended_at IS NULL',[candidate.sub,candidate.version])
    // Never elevate an existing cookie from before admin OTP was required.
    if(account){
      const admin=isAdminKey(account.email_key)
      if(!admin || (candidate.adminOtp && account.email_verified_at)){
        res.locals.uid=candidate.sub
        res.locals.sessionVersion=candidate.version
        res.locals.needsUsername=account.needs_username
        res.locals.isAdmin=admin
      }
    }
  }
  // A tab names the member it was opened for. After an account switch in another tab, its
  // changes would otherwise be made as somebody else. Signing in and out stays possible.
  const member=req.headers['x-scarr-member']
  if(member && res.locals.uid && member!==res.locals.uid && !['GET','HEAD','OPTIONS'].includes(req.method)
    && (!req.path.startsWith('/auth/') || req.path==='/auth/logout-all')){
    res.status(409).json({code:'other_account',error:'This browser is now signed in to a different account. Nothing was changed. Reload the page to go on.'})
    return
  }
  next()
})
const signedIn:RequestHandler=(_req,res,next)=>{
  if (!res.locals.uid) {res.status(401).json({error:'please sign in again'}); return}
  next()
}
const limit=(count:number)=>rateLimit({
  windowMs: 15*60*1000, limit:count, standardHeaders:'draft-8', legacyHeaders:false,
  message:{error:'too many attempts. try again in a few minutes.'}
})
const missing=(res:Response)=>res.status(404).json({error:'nothing here'})
await identity(app,{
  secret:env.JWT_SECRET,secure:cookieOptions.secure,limit:limit(30),signedIn,passwordLimit:limit(12),
  async session(res,user,adminOtp=false){
    const {rows:[state]}=await db.query('SELECT suspended_at FROM users WHERE id=$1',[user.id])
    if(state?.suspended_at){res.status(403).json({error:'this account is suspended. contact the site owner.'});return}
    const token=jwt.sign({version:user.session_version,adminOtp},env.JWT_SECRET,{algorithm:'HS256',issuer:'longhand',subject:user.id,expiresIn:'7d'})
    res.cookie(cookie,token,{...cookieOptions,maxAge:604800000}).json({user:{id:user.id,username:user.username,is_admin:adminOtp}})
  }
})
app.post('/auth/logout',(_req,res)=>{res.clearCookie(cookie,cookieOptions).sendStatus(204)})
profiles(app,signedIn,limit)
writing(app,signedIn,limit)
app.post('/auth/logout-all',signedIn,async(_req,res)=>{
  await db.query('UPDATE users SET session_version=session_version+1 WHERE id=$1',[res.locals.uid])
  res.clearCookie(cookie,cookieOptions).sendStatus(204)
})
app.get('/auth/me',async(_req,res)=>{
  const user=res.locals.uid && await profile({id:res.locals.uid},res.locals.uid)
  res.json({user:user?{...user,is_admin:res.locals.isAdmin,needs_username:res.locals.needsUsername}:null})
})

// Public projection is explicit. Never send keystroke logs, how a score was made or account details.
const shownScore='round(p.score/20,2)::float8'
const made="CASE WHEN NOT p.used_voice THEN 'typed' WHEN (p.score_breakdown->'voice'->>'share')::float8>=.9 THEN 'spoken' ELSE 'both' END AS made"
// Writers can correct a post for this long. Only they are told when it ends.
const editTime="interval '30 minutes'"
const select = `SELECT p.id, p.body,p.user_id,p.char_count,p.created_at,${shownScore} AS score,
  ${made},CASE WHEN p.user_id=$1 AND p.created_at>now()-${editTime} THEN p.created_at+${editTime} END AS editable_until,
  CASE WHEN p.user_id=$1 THEN p.revision END AS revision,
  p.pinned_at,p.tags,u.username,
  (SELECT saved_at FROM bookmarks WHERE user_id=$1 AND post_id=p.id) AS saved_at,u.display_name,u.avatar_version,
  (SELECT count(*)::int FROM comments WHERE post_id=p.id AND deleted_at IS NULL AND ${unblocked('user_id','$1')}) AS comment_count,
  EXISTS(SELECT 1 FROM follows WHERE following_id=p.user_id AND follower_id=$1) AS followed_by_me,
  (SELECT count(*)::int FROM likes WHERE post_id=p.id) AS like_count,
  EXISTS(SELECT 1 FROM likes WHERE user_id=$1 AND post_id=p.id) AS liked_by_me
  FROM posts p JOIN users u ON u.id=p.user_id WHERE p.deleted_at IS NULL AND ${unblocked('p.user_id','$1')}`
const pageQuery=z.object({q:z.string().trim().max(100).refine(s=>!s.includes('\0')).default(''),tag:z.enum(tagKeys).optional(),cursor:z.string().max(300).optional(),sort:z.enum(['latest','top','home','for-you','following']).default('latest')})
const cursorSchema=z.tuple([z.iso.datetime(),id,z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)])
async function page(query:unknown, viewer?:string, author?:string, saved=false) {
  const {cursor,sort:requested,q,tag}=pageQuery.parse(query)
  const sort=requested==='home' ? (viewer
    ? (await db.query('SELECT home_feed FROM users WHERE id=$1',[viewer])).rows[0]?.home_feed??'for-you'
    : 'latest') : requested
  let after
  if(cursor) {
    let data:unknown
    try {data=JSON.parse(Buffer.from(cursor,'base64url').toString())} catch {data=null}
    after=cursorSchema.parse(data)
  }
  // Treat follows as a 12-hour head start. Each additional appreciation
  // contributes less than the previous one, up to 24 hours in total.
  const rank=saved?'floor(extract(epoch FROM saved_at)*1000)::bigint'
    :author && sort==='latest'?'coalesce(floor(extract(epoch FROM pinned_at)*1000)::bigint,0)'
    :sort==='for-you'?`floor(extract(epoch FROM created_at)*1000)::bigint
    + CASE WHEN followed_by_me OR user_id=$1 THEN 43200000 ELSE 0 END
    + round(least(86400000,21600000*ln(1+(SELECT count(*) FROM appreciations WHERE recipient_id=feed.user_id))))::bigint`
    :sort==='top'?'like_count':'0::bigint'
  const args:unknown[]=[viewer??null,author??null,q,tag??null,tagsMatching(q)]
  if(after)args.push(after[2],after[0],after[1])
  const {rows}=await db.query(`WITH feed AS (
      ${select} AND ($2::uuid IS NULL OR p.user_id=$2)
        AND ($3='' OR strpos(${fold('p.body')},${fold('$3::text')})>0 OR p.tags && $5::text[])
        AND ($4::text IS NULL OR p.tags @> ARRAY[$4::text])
    ), ranked AS (
      SELECT feed.*, ${rank} AS priority FROM feed ${saved?'WHERE saved_at IS NOT NULL':sort==='following'?'WHERE followed_by_me':''}
    ) SELECT * FROM ranked ${after?'WHERE (priority,created_at,id)<($6,$7,$8)':''}
    ORDER BY priority DESC,created_at DESC,id DESC LIMIT 9`,args)
  const last=rows[7]
  const posts=rows.slice(0,8).map(({priority,saved_at,...post})=>({...post,bookmarked:!!saved_at}))
  return {posts,sort,next_cursor:rows.length>8 ?
    Buffer.from(JSON.stringify([last.created_at,last.id,Number(last.priority)])).toString('base64url'):null}
}
app.get('/posts',async(req,res)=>{res.json(await page(req.query,res.locals.uid))})
app.get('/me/bookmarks',signedIn,async(req,res)=>{
  res.json(await page({...req.query,sort:'latest'},res.locals.uid,undefined,true))
})
app.get('/posts/:id',async(req,res)=>{
  const {rows}=await db.query(select+' AND p.id=$2',[res.locals.uid??null,id.parse(req.params.id)])
  if(!rows.length){missing(res);return}
  const {saved_at,...post}=rows[0]
  res.json({...post,bookmarked:!!saved_at})
})
app.get('/users/:username',async(req,res)=>{
  const user=await profile({username:username.parse(req.params.username)},res.locals.uid)
  if(!user || await hasBlocked(user.id,res.locals.uid)){missing(res);return}
  res.json({user,...await page(req.query,res.locals.uid,user.id)})
})
app.post('/posts',signedIn,limit(12),express.json({limit:'650kb'}),async(req,res)=>{
  const {body,keystroke_log,used_voice,voice_log,tags,tag,submission_id}=bodySchema.parse(req.body)
  const count=[...body].length
  const spoken=used_voice && voice_log.length?voice_log:null
  const {score,breakdown}=scorePost(body,keystroke_log,spoken)
  const chosen=[...new Set(tags.length?tags:tag?[tag]:[])]
  const insert=()=>db.query(`INSERT INTO posts AS p(user_id,body,char_count,score,score_breakdown,keystroke_log,used_voice,tags,voice_log,submission_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    ON CONFLICT (user_id,submission_id) WHERE submission_id IS NOT NULL DO NOTHING RETURNING id,${shownScore} AS score`,
    [res.locals.uid,body,count,score,breakdown,JSON.stringify(keystroke_log),used_voice,chosen,spoken && JSON.stringify(spoken),submission_id??null])
  let {rows}=await insert()
  if(!rows.length){
    // The first attempt arrived even though its answer was lost. Hand back that post.
    const known=[res.locals.uid,submission_id]
    const {rows:[first]}=await db.query(`SELECT id,${shownScore} AS score FROM posts p WHERE user_id=$1 AND submission_id=$2 AND deleted_at IS NULL`,known)
    if(first){res.json(first);return}
    // It was deleted since, so this really is a new one.
    await db.query('UPDATE posts SET submission_id=NULL WHERE user_id=$1 AND submission_id=$2 AND deleted_at IS NOT NULL',known)
    rows=(await insert()).rows
    if(!rows.length){res.status(409).json({error:'this story is being published already. check your profile.'});return}
  }
  res.status(201).json(rows[0])
})
app.patch('/posts/:id',signedIn,limit(40),express.json({limit:'650kb'}),async(req,res)=>{
  const {body,keystroke_log,tags,revision}=z.object({...written,revision:z.number().int().nonnegative().optional()}).parse(req.body)
  const chosen=[...new Set(tags)]
  const args=[id.parse(req.params.id),res.locals.uid]
  const client=await db.connect()
  try{
    await client.query('BEGIN')
    const refuse=async(status:number,error:string)=>{await client.query('ROLLBACK');res.status(status).json({error})}
    const {rows:[post]}=await client.query(`SELECT body,tags,revision,keystroke_log,CASE WHEN used_voice THEN voice_log END AS heard,
      created_at>now()-${editTime} AS open FROM posts WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL FOR UPDATE`,args)
    if(!post){await refuse(404,'nothing here');return}
    if(!post.open){await refuse(403,'posts can be edited for 30 minutes after publishing. that time is over.');return}
    const now=()=>client.query(`SELECT id,body,tags,revision,${shownScore} AS score,${made} FROM posts p WHERE id=$1`,[args[0]])
    // Trying again after a lost answer finds the edit already saved.
    if(body===post.body && chosen.join()===post.tags.join()){
      const {rows}=await now()
      await client.query('COMMIT');res.json(rows[0]);return
    }
    // Never replace an edit this one did not start from. The writer sees both versions.
    if(revision!==undefined && revision!==post.revision){
      const {rows:[latest]}=await now()
      await client.query('ROLLBACK')
      res.status(409).json({code:'edited_elsewhere',error:'This post was edited in another tab or on another device. Your changes are not saved yet.',latest});return
    }
    // The first typing log cannot vouch for new words, so the edit needs keys of its own.
    if(keystroke_log.length<20000 && typedKeys(keystroke_log)<Math.floor(added(post.body,body)*.95)){
      await refuse(400,'this text was not typed here. type your changes out.');return
    }
    if(body!==post.body){
      const log=[...post.keystroke_log,...keystroke_log].slice(0,20000)
      const {score,breakdown}=scorePost(body,log,post.heard)
      await client.query('UPDATE posts SET body=$2,char_count=$3,keystroke_log=$4,score=$5,score_breakdown=$6 WHERE id=$1',
        [args[0],body,[...body].length,JSON.stringify(log),score,breakdown])
    }
    const {rows}=await client.query(`UPDATE posts AS p SET tags=$2,tag=NULL,revision=revision+1 WHERE id=$1 RETURNING id,body,tags,revision,${shownScore} AS score,${made}`,[args[0],chosen])
    await client.query('COMMIT')
    res.json(rows[0])
  }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
})
app.delete('/posts/:id',signedIn,async(req,res)=>{
  const result=await db.query('UPDATE posts SET deleted_at=now() WHERE id=$1 AND (user_id=$2 OR $3::boolean) AND deleted_at IS NULL',
    [id.parse(req.params.id),res.locals.uid,res.locals.isAdmin])
  if(!result.rowCount){missing(res);return}
  res.sendStatus(204)
})
const adminOnly:RequestHandler=(_req,res,next)=>{
  if(!res.locals.isAdmin){res.status(403).json({error:'administrator access required'});return}
  next()
}
app.get('/admin/users',signedIn,adminOnly,async(req,res)=>{
  const cursor=username.optional().parse(req.query.cursor)
  const {q}=pageQuery.pick({q:true}).parse(req.query)
  // Email addresses are shown to administrators only.
  const {rows}=await db.query(`
    SELECT id,username,display_name,avatar_version,email,created_at,suspended_at IS NOT NULL AS suspended,
      email_key=ANY($3::text[]) AS is_admin,
      (SELECT count(*)::int FROM posts WHERE user_id=users.id AND deleted_at IS NULL) AS post_count
    FROM users WHERE ($1::varchar IS NULL OR username>$1)
      AND ($2='' OR strpos(${fold("concat_ws(' ',username,display_name,email)")},${fold('$2::text')})>0)
    ORDER BY username LIMIT 21`,[cursor??null,q,adminKeys])
  res.json({people:rows.slice(0,20),next_cursor:rows.length>20?rows[19].username:null})
})
app.get('/admin/summary',signedIn,adminOnly,async(_req,res)=>{
  const {rows:[totals]}=await db.query(`SELECT
    (SELECT count(*)::int FROM users) AS members,
    (SELECT count(*)::int FROM users WHERE created_at>now()-interval '7 days') AS new_members,
    (SELECT count(*)::int FROM users WHERE suspended_at IS NOT NULL) AS suspended,
    (SELECT count(*)::int FROM posts WHERE deleted_at IS NULL) AS posts,
    (SELECT count(*)::int FROM posts WHERE deleted_at IS NULL AND created_at>now()-interval '7 days') AS new_posts,
    (SELECT count(*)::int FROM comments c JOIN posts p ON p.id=c.post_id WHERE c.deleted_at IS NULL AND p.deleted_at IS NULL) AS comments,
    (SELECT count(*)::int ${openReports}) AS reports`)
  res.json(totals)
})
const suspension:RequestHandler=async(req,res)=>{
  const target=id.parse(req.params.id)
  const suspend=req.method==='POST'
  // Ending existing sessions keeps old cookies from working after a restore.
  const result=await db.query(`UPDATE users SET suspended_at=CASE WHEN $2 THEN coalesce(suspended_at,now()) END,
    session_version=session_version+1 WHERE id=$1 AND email_key<>ALL($3::text[])`,[target,suspend,adminKeys])
  if(!result.rowCount){
    const known=await db.query('SELECT 1 FROM users WHERE id=$1',[target])
    if(known.rowCount)res.status(400).json({error:'administrator accounts cannot be suspended'})
    else missing(res)
    return
  }
  res.sendStatus(204)
}
app.post('/admin/users/:id/suspension',signedIn,adminOnly,suspension)
app.delete('/admin/users/:id/suspension',signedIn,adminOnly,suspension)
// Use the immutable ID so a stale page cannot remove a replacement account.
app.delete('/admin/users/:id',signedIn,adminOnly,async(req,res)=>{
  const target=id.parse(req.params.id)
  if(!await removeAccount(target)){missing(res);return}
  if(target===res.locals.uid)res.clearCookie(cookie,cookieOptions)
  res.sendStatus(204)
})
const like:RequestHandler=async(req,res)=>{
  const params=[id.parse(req.params.id),res.locals.uid]
  const op=req.method==='POST'?
    'INSERT INTO likes(post_id,user_id) SELECT id,$2 FROM target ON CONFLICT DO NOTHING':
    'DELETE FROM likes WHERE post_id IN (SELECT id FROM target) AND user_id=$2'
  const result=await db.query(`WITH target AS (SELECT id FROM posts WHERE id=$1 AND deleted_at IS NULL AND ${unblocked('user_id','$2')} FOR SHARE),
    changed AS (${op} RETURNING post_id) SELECT id FROM target`,params)
  if(!result.rowCount){missing(res);return}
  const {rows:[state]}=await db.query(`SELECT count(*)::int AS like_count,
    count(*) FILTER (WHERE user_id=$2)>0 AS liked_by_me FROM likes WHERE post_id=$1`,params)
  res.json(state)
}
app.post('/posts/:id/like',signedIn,like)
app.delete('/posts/:id/like',signedIn,like)
social(app,signedIn,limit)
comments(app,signedIn,limit)
notifications(app,signedIn)
safety(app,{signedIn,adminOnly,limit,endSession:res=>{res.clearCookie(cookie,cookieOptions)}})
app.use((_req,res)=>{missing(res)})
const errors:ErrorRequestHandler=(err,_req,res,_next)=>{
  if(err instanceof z.ZodError) {res.status(400).json({error:err.issues[0].message});return}
  if(err.code==='23505'){res.status(409).json({error:err.constraint==='users_username_key'?'that username is taken. choose another.':'email or username already in use'});return}
  // Dates PostgreSQL cannot represent come from an edited page cursor.
  if(err.code==='22008' || err.code==='22007'){res.status(400).json({error:'invalid page'});return}
  if(err.status>=400 && err.status<500){res.status(err.status).json({error:'invalid request body'});return}
  console.error('request failed',err.name,err.code)
  res.status(500).json({error:'something went wrong. try again.'})
}
app.use(errors)
await db.query('SELECT 1')
export const listener=app.listen(env.PORT,env.API_HOST,()=>console.log('Scarr API listening on',env.PORT))
