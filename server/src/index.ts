import {profile,social} from './social.js'
import {writing} from './writing.js'
import {profiles} from './profiles.js'
import 'dotenv/config'
import express, {type RequestHandler, type ErrorRequestHandler, type Request, type Response} from 'express'
import {rateLimit} from 'express-rate-limit'
import {measure} from './measure.js'
import {keepForgetting} from './forget.js'
import helmet from 'helmet'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import jwt from 'jsonwebtoken'
import {adminKeys,isAdminKey} from './admin.js'
import {identity} from './identity.js'
import {z} from 'zod'
import type {PoolClient} from 'pg'
import {asMember,db,fold,hasBlocked} from './db.js'
import {isIP} from 'node:net'
import {removeAccount,safety} from './safety.js'
import {search} from './search.js'
import {notifications} from './notifications.js'
import {inOrder,tagKeys,tagsFit,tagsMatching} from './tags.js'
import {scorePost,scoreVersion} from './score.js'
import {added} from './edits.js'
import {comments} from './comments.js'
import {moderation,openReports,removeContent} from './moderation.js'
import {answered,canAnswer,connections} from './connections.js'
import {byline,commentShown,storyShown} from './anonymous.js'
import {shared,shareTerms,sharing} from './sharing.js'
import {leaving,over} from './leaving.js'
import {drafts,endDraft,ending,seen,tickedElsewhere} from './drafts.js'
import {kinds} from './kinds.js'
import {discovery,findable} from './discovery.js'
import {review} from './review.js'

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
  tags:z.array(z.enum(tagKeys,'choose tags from the list')).max(3,'choose one topic and one detail').refine(tagsFit,'choose one topic and one detail that goes with it. if you can’t, reload the page.').transform(inOrder).default([]),
  experience_type:z.enum(kinds,'choose a kind of experience from the list').nullish()
}
const typedKeys=(log:readonly (readonly [number,string])[])=>log.filter(([,t])=>t==='c'||t==='s'||t==='n').length
const bodySchema=z.object({
  ...written,
  used_voice:z.boolean().default(false),
  // Pause lengths and word counts from dictation. Drafts from before this have none.
  voice_log:z.array(z.tuple([z.number().int().nonnegative(),z.number().int().positive().max(200)])).max(6000).default([]),
  // Pages opened before tags could be combined still send one.
  tag:z.enum(tagKeys,'choose tags from the list').nullish(),
  submission_id:z.uuid().optional(),
  related_to:z.uuid().nullish(),
  anonymous:z.boolean().default(false),
  allow_sharing:z.boolean().default(false),
  draft_end:ending.optional(),
  // Which draft this is, the last story from it that the writer knows about, and whether they
  // asked for another story of its own. Pages opened before an update send none of this.
  draft:z.object({id:z.string().min(1).max(40),after:id.nullish(),separate:z.boolean().default(false),
    // The ticks of "Post anonymously" that the writer took back for this text.
    undone:seen.default({})}).optional()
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
    const {rows:[account]}=await db.query('SELECT email_key,email_verified_at,needs_username FROM users WHERE id=$1 AND session_version=$2 AND suspended_at IS NULL AND delete_after IS NULL',[candidate.sub,candidate.version])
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
  // A tab names the member it was opened for. After an account switch in another tab, it would
  // otherwise read and change things as somebody else. Signing in and out stays possible.
  const member=req.headers['x-scarr-member']
  if(member && res.locals.uid && member!==res.locals.uid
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
const codes=limit(30)
const session=async(res:Response,user:{id:string,username:string,session_version:number},adminOtp=false)=>{
    const {rows:[state]}=await db.query('SELECT suspended_at,delete_after,delete_after<=clock_timestamp() AS over FROM users WHERE id=$1',[user.id])
    // Their day has passed. It does not wait for the next check, and staying is no longer offered.
    if(state?.over && await removeAccount(user.id,db,true)){res.status(410).json(over);return}
    if(state?.suspended_at){res.status(403).json({error:'this account is suspended. contact the site owner.'});return}
    // Signing in alone does not cancel a deletion. They are asked, and stay signed out until they decide.
    if(state?.delete_after){
      const keep=jwt.sign({version:user.session_version,adminOtp},env.JWT_SECRET,{algorithm:'HS256',issuer:'longhand-keep',subject:user.id,expiresIn:'15m'})
      res.status(202).json({leaving:{until:state.delete_after,keep}});return
    }
    const token=jwt.sign({version:user.session_version,adminOtp},env.JWT_SECRET,{algorithm:'HS256',issuer:'longhand',subject:user.id,expiresIn:'7d'})
    res.cookie(cookie,token,{...cookieOptions,maxAge:604800000}).json({user:{id:user.id,username:user.username,is_admin:adminOtp}})
}
await identity(app,{secret:env.JWT_SECRET,secure:cookieOptions.secure,limit:codes,signedIn,passwordLimit:limit(12),session})
await leaving(app,{secret:env.JWT_SECRET,limit:codes,session})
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
// Null when there was too little to judge.
const shownScore="CASE WHEN NOT p.score_breakdown ? 'insufficient' THEN round(p.score/20,2)::float8 END"
const made="CASE WHEN NOT p.used_voice THEN 'typed' WHEN (p.score_breakdown->'voice'->>'share')::float8>=.9 THEN 'spoken' ELSE 'both' END AS made"
// Writers can correct a post for this long. Only they are told when it ends.
const editTime="interval '30 minutes'"
const select = `SELECT p.id, p.body,${byline('p.is_anonymous')},p.is_anonymous,coalesce(p.user_id=$1,false) AS is_mine,p.char_count,p.created_at,CASE WHEN p.user_id=$1 THEN ${shownScore} END AS score,
  ${made},CASE WHEN p.user_id=$1 AND p.created_at>now()-${editTime} THEN p.created_at+${editTime} END AS editable_until,
  CASE WHEN p.user_id=$1 THEN p.revision END AS revision,
  CASE WHEN p.user_id=$1 THEN ${shared('p')} END AS allows_sharing,p.pinned_at,p.tags,p.experience_type,${answered('$1')},
  (SELECT count(*)::int FROM been_there WHERE post_id=p.id) AS been_count,
  EXISTS(SELECT 1 FROM been_there WHERE user_id=$1 AND post_id=p.id) AS been_by_me,
  (SELECT saved_at FROM bookmarks WHERE user_id=$1 AND post_id=p.id) AS saved_at,
  (SELECT count(*)::int FROM comments c WHERE c.post_id=p.id AND c.deleted_at IS NULL AND ${commentShown('c','$1')}) AS comment_count,
  NOT p.is_anonymous AND EXISTS(SELECT 1 FROM follows WHERE following_id=p.user_id AND follower_id=$1) AS followed_by_me,
  (SELECT count(*)::int FROM likes WHERE post_id=p.id) AS like_count,
  EXISTS(SELECT 1 FROM likes WHERE user_id=$1 AND post_id=p.id) AS liked_by_me,${findable('p','u')} AS findable
  FROM posts p JOIN users u ON u.id=p.user_id WHERE p.deleted_at IS NULL AND ${storyShown('p','$1')}`
const pageQuery=z.object({q:z.string().trim().max(100).refine(s=>!s.includes('\0')).default(''),tag:z.enum(tagKeys).optional(),type:z.enum(kinds).optional(),cursor:z.string().max(300).optional(),sort:z.enum(['latest','top','home','for-you','following']).default('latest')})
const cursorSchema=z.tuple([z.iso.datetime(),id,z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),z.iso.datetime().optional()])
/** With an author, only the stories that carry their name, or with `anonymous` only the ones that don't. */
async function page(query:unknown, viewer?:string, author?:string, saved=false, anonymous=false) {
  const {cursor,sort:requested,q,tag,type}=pageQuery.parse(query)
  const sort=requested==='home' ? (viewer
    ? (await db.query('SELECT home_feed FROM users WHERE id=$1',[viewer])).rows[0]?.home_feed??'for-you'
    : 'latest') : requested
  let after
  if(cursor) {
    let data:unknown
    try {data=JSON.parse(Buffer.from(cursor,'base64url').toString())} catch {data=null}
    after=cursorSchema.parse(data)
  }
  // Every page is ranked as things stood for the first one. A story that becomes popular while
  // someone reads would otherwise move past the place they have reached and never be shown.
  const asOf=after?.[3]??(await db.query('SELECT now()::timestamptz(3) AS now')).rows[0].now
  // Treat follows as a 12-hour head start. Each additional appreciation
  // contributes less than the previous one, up to 24 hours in total.
  const rank=saved?'floor(extract(epoch FROM saved_at)*1000)::bigint'
    :author && sort==='latest'?'coalesce(floor(extract(epoch FROM pinned_at)*1000)::bigint,0)'
    :sort==='for-you'?`floor(extract(epoch FROM created_at)*1000)::bigint
    + CASE WHEN is_mine OR EXISTS(SELECT 1 FROM follows WHERE follower_id=$1 AND following_id=feed.user_id AND created_at<=$7) THEN 43200000 ELSE 0 END
    + round(least(86400000,21600000*ln(1+(SELECT count(*) FROM appreciations WHERE recipient_id=feed.user_id AND created_at<=$7))))::bigint`
    :sort==='top'?'(SELECT count(*) FROM likes WHERE post_id=feed.id AND created_at<=$7)':'0::bigint'
  const args:unknown[]=[viewer??null,author??null,q,tag??null,tagsMatching(q),type??null,asOf]
  if(after)args.push(after[2],after[0],after[1])
  const {rows}=await db.query(`WITH feed AS (
      ${select} AND ${author?`p.user_id=$2 AND ${anonymous?'':'NOT '}p.is_anonymous`:'$2::uuid IS NULL'}
        AND ($3='' OR strpos(${fold('p.body')},${fold('$3::text')})>0 OR p.tags && $5::text[])
        AND ($4::text IS NULL OR p.tags @> ARRAY[$4::text])
        AND ($6::text IS NULL OR p.experience_type=$6)
    ), ranked AS (
      SELECT feed.*, ${rank} AS priority FROM feed ${saved?'WHERE saved_at IS NOT NULL':sort==='following'?'WHERE followed_by_me':''}
    ) SELECT * FROM ranked WHERE $7::timestamptz IS NOT NULL ${after?'AND (priority,created_at,id)<($8,$9,$10)':''}
    ORDER BY priority DESC,created_at DESC,id DESC LIMIT 9`,args)
  const last=rows[7]
  const posts=rows.slice(0,8).map(({priority,saved_at,...post})=>({...post,bookmarked:!!saved_at}))
  return {posts,sort,next_cursor:rows.length>8 ?
    Buffer.from(JSON.stringify([last.created_at,last.id,Number(last.priority),asOf])).toString('base64url'):null}
}
app.get('/posts',async(req,res)=>{res.json(await page(req.query,res.locals.uid))})
app.get('/me/bookmarks',signedIn,async(req,res)=>{
  res.json(await page({...req.query,sort:'latest'},res.locals.uid,undefined,true))
})
// Only ever the member's own. Nobody can ask for someone else's.
app.get('/me/anonymous',signedIn,async(req,res)=>{
  const {rows:[totals]}=await db.query(`WITH mine AS (SELECT id FROM posts WHERE user_id=$1 AND is_anonymous AND deleted_at IS NULL) SELECT
    (SELECT count(*)::int FROM mine) AS stories,
    (SELECT count(*)::int FROM likes WHERE post_id IN (SELECT id FROM mine)) AS likes,
    (SELECT count(*)::int FROM been_there WHERE post_id IN (SELECT id FROM mine)) AS been,
    (SELECT count(*)::int FROM comments WHERE post_id IN (SELECT id FROM mine) AND deleted_at IS NULL AND user_id<>$1) AS comments`,[res.locals.uid])
  res.json({...await page(req.query,res.locals.uid,res.locals.uid,false,true),totals})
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
  const {body,keystroke_log,used_voice,voice_log,tags,tag,submission_id,experience_type,related_to,draft_end,anonymous,allow_sharing,draft}=bodySchema.parse(req.body)
  const count=[...body].length
  const spoken=used_voice && voice_log.length?voice_log:null
  const {score,breakdown}=scorePost(body,keystroke_log,spoken)
  const chosen=[...new Set(tags.length?tags:tag?[tag]:[])]
  const uid=res.locals.uid
  const insert=(c:PoolClient)=>c.query(`INSERT INTO posts AS p(user_id,body,char_count,score,score_breakdown,keystroke_log,used_voice,tags,voice_log,submission_id,experience_type,related_to,score_version,is_anonymous,share_at,share_terms,draft_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,CASE WHEN $15 THEN now() END,CASE WHEN $15 THEN ${shareTerms} END,$16)
    ON CONFLICT (user_id,submission_id) WHERE submission_id IS NOT NULL DO NOTHING RETURNING id,${shownScore} AS score,${shared('p')} AS allows_sharing`,
    [uid,body,count,score,breakdown,JSON.stringify(keystroke_log),used_voice,chosen,spoken && JSON.stringify(spoken),submission_id??null,experience_type??null,related_to??null,scoreVersion,anonymous,allow_sharing,draft?.id??null])
  const answer=await asMember<{status:number,json:object,ended?:boolean}>(res,async c=>{
    // One attempt at a time for each draft, whichever tab it comes from.
    if(draft || submission_id)await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[uid+':'+(draft?.id??submission_id)])
    // An earlier attempt may have arrived although its answer was lost. Its tags or the choice about
    // the name may differ by now. A story the writer deleted does not count, one taken down does.
    const {rows:[first]}=await c.query(`SELECT * FROM (
        SELECT id,body,is_anonymous,created_at,draft_id,submission_id IS NOT DISTINCT FROM $2 AND $2 IS NOT NULL AS exact,${shownScore} AS score,deleted_at,
          hidden_at IS NOT NULL OR EXISTS(SELECT 1 FROM moderation_log WHERE target_id=p.id AND action='delete_story') AS taken_down
        FROM posts p WHERE user_id=$1 AND (submission_id=$2 OR draft_id=$3)
      ) p WHERE (deleted_at IS NULL OR taken_down) AND (exact OR ((taken_down OR NOT $5)
        AND created_at>coalesce((SELECT created_at FROM posts WHERE user_id=$1 AND submission_id=$4 AND draft_id=$3),'-infinity')))
      ORDER BY exact DESC,created_at DESC LIMIT 1`,[uid,submission_id??null,draft?.id??null,draft?.after??null,!!draft?.separate])
    if(first){
      // Taking the permission back always counts, whatever else changed. Giving it is only taken from the first attempt.
      if(!allow_sharing)await c.query('UPDATE posts SET share_ended_at=now() WHERE id=$1 AND share_at IS NOT NULL AND share_ended_at IS NULL',[first.id])
      const {rows:[{allows_sharing}]}=await c.query(`SELECT ${shared('p')} AS allows_sharing FROM posts p WHERE id=$1`,[first.id])
      if(first.taken_down)return {status:409,json:{code:'taken_down',latest:{allows_sharing},error:'This story was already published, and an administrator took it down. It can’t be published again.'}}
      const latest={id:first.id,anonymous:first.is_anonymous,same_words:first.body===body,allows_sharing}
      // The name was left out or shown, and that cannot change any more. Never offer a second copy with the other choice.
      if(first.is_anonymous!==anonymous)return {status:409,ended:latest.same_words,json:{code:'published_as',latest,error:first.is_anonymous?'This story was already published anonymously, and that can’t be changed.':'This story was already published with your name. You can delete it if you don’t want that.'}}
      if(!first.exact)return {status:409,ended:latest.same_words,json:{code:'draft_published',latest,error:latest.same_words?'This story was already published, but with the tags and choices from before. You can change its tags for 30 minutes after publishing.':
        'An earlier version of this story was already published. Your newest changes aren’t in it.'}}
      return {status:200,ended:true,json:{id:first.id,score:first.score,allows_sharing}}
    }
    if(related_to && !await canAnswer(related_to,uid,c))
      return {status:409,json:{code:'original_gone',error:'The story you were answering isn’t available any more. Your draft is safe.'}}
    // A name can't be taken back once it is public, so a tick made on another device comes first.
    if(!anonymous && draft && await tickedElsewhere(uid,draft.id,draft.undone,c))
      return {status:409,json:{code:'draft_changed',error:'You chose to post this anonymously in another tab or on another device. Check the box, then publish again.'}}
    // The writer deleted the first one, so this really is a new one.
    if(submission_id)await c.query('UPDATE posts SET submission_id=NULL WHERE user_id=$1 AND submission_id=$2 AND deleted_at IS NOT NULL',[uid,submission_id])
    const {rows:[made]}=await insert(c)
    return made?{status:201,ended:true,json:made}:{status:409,json:{error:'this story is being published already. check your profile.'}}
  })
  if(!answer)return
  // The story is saved by now. A copy of the draft left behind is removed the next time it is opened.
  if(answer.ended && draft_end)await endDraft(uid,draft_end).catch(e=>console.warn('draft not cleared',e.code))
  res.status(answer.status).json(answer.json)
})
app.patch('/posts/:id',signedIn,limit(40),express.json({limit:'650kb'}),async(req,res)=>{
  const {body,keystroke_log,tags,revision,experience_type}=z.object({...written,
    // Left out when they were not changed. A story from before may have a mix that is no longer offered.
    tags:written.tags.unwrap().optional(),revision:z.number().int().nonnegative().optional()}).parse(req.body)
  const args=[id.parse(req.params.id),res.locals.uid]
  const client=await db.connect()
  try{
    await client.query('BEGIN')
    const refuse=async(status:number,error:string)=>{await client.query('ROLLBACK');res.status(status).json({error})}
    const {rows:[post]}=await client.query(`SELECT body,tags,experience_type,revision,keystroke_log,CASE WHEN used_voice THEN voice_log END AS heard,
      created_at>now()-${editTime} AS open FROM posts WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL FOR UPDATE`,args)
    if(!post){await refuse(404,'nothing here');return}
    if(!post.open){await refuse(403,'posts can be edited for 30 minutes after publishing. that time is over.');return}
    const chosen=tags?[...new Set(tags)]:post.tags
    const now=()=>client.query(`SELECT id,body,tags,experience_type,revision,${shownScore} AS score,${made} FROM posts p WHERE id=$1`,[args[0]])
    // Trying again after a lost answer finds the edit already saved.
    // Pages opened before kinds existed don't mention one. That must not clear it.
    const kind=experience_type===undefined?post.experience_type:experience_type
    if(body===post.body && chosen.join()===post.tags.join() && kind===post.experience_type){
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
      await client.query('UPDATE posts SET body=$2,char_count=$3,keystroke_log=$4,score=$5,score_breakdown=$6,score_version=$7 WHERE id=$1',
        [args[0],body,[...body].length,JSON.stringify(log),score,breakdown,scoreVersion])
    }
    const {rows}=await client.query(`UPDATE posts AS p SET tags=$2,tag=NULL,experience_type=$3,revision=revision+1 WHERE id=$1 RETURNING id,body,tags,experience_type,revision,${shownScore} AS score,${made}`,[args[0],chosen,kind])
    await client.query('COMMIT')
    res.json(rows[0])
  }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
})
app.delete('/posts/:id',signedIn,express.json({limit:'6kb'}),async(req,res)=>{
  const post=id.parse(req.params.id)
  const result=await db.query('UPDATE posts SET deleted_at=now() WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL',[post,res.locals.uid])
  if(!result.rowCount && !(res.locals.isAdmin && await removeContent(res,'story',post,req.body))){missing(res);return}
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
      -- Counting anonymous stories here would show who wrote one.
      (SELECT count(*)::int FROM posts WHERE user_id=users.id AND deleted_at IS NULL AND NOT is_anonymous) AS post_count,delete_after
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
const like:RequestHandler=async(req,res)=>{
  const params=[id.parse(req.params.id),res.locals.uid]
  const op=req.method==='POST'?
    'INSERT INTO likes(post_id,user_id) SELECT id,$2 FROM target ON CONFLICT DO NOTHING':
    'DELETE FROM likes WHERE post_id IN (SELECT id FROM target) AND user_id=$2'
  const result=await db.query(`WITH target AS (SELECT id FROM posts p WHERE id=$1 AND deleted_at IS NULL AND ${storyShown('p','$2')} FOR SHARE),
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
connections(app,signedIn,limit)
search(app,limit)
discovery(app)
drafts(app,signedIn,limit)
sharing(app,{signedIn,adminOnly,limit})
measure(app,{signedIn,adminOnly,limit})
review(app,{signedIn,adminOnly})
moderation(app,{signedIn,adminOnly,ended:res=>{res.clearCookie(cookie,cookieOptions)}})
safety(app,{signedIn,limit,secret:env.JWT_SECRET,endSession:res=>{res.clearCookie(cookie,cookieOptions)}})
app.use((_req,res)=>{missing(res)})
const errors:ErrorRequestHandler=(err,_req,res,_next)=>{
  if(err instanceof z.ZodError) {res.status(400).json({error:err.issues[0].message});return}
  if(err.code==='23505'){res.status(409).json({error:err.constraint==='users_username_key'?'that username is taken. choose another.':'email or username already in use'});return}
  // The story this one answers was deleted at the same moment.
  if(err.code==='23503' && err.constraint==='posts_related_to_fkey'){res.status(409).json({code:'original_gone',error:'The story you were answering isn’t available any more. Your draft is safe.'});return}
  // Dates PostgreSQL cannot represent come from an edited page cursor.
  if(err.code==='22008' || err.code==='22007'){res.status(400).json({error:'invalid page'});return}
  if(err.status>=400 && err.status<500){res.status(err.status).json({error:'invalid request body'});return}
  console.error('request failed',err.name,err.code)
  res.status(500).json({error:'something went wrong. try again.'})
}
app.use(errors)
await db.query('SELECT 1')
keepForgetting()
export const listener=app.listen(env.PORT,env.API_HOST,()=>console.log('Scarr API listening on',env.PORT))
