import express,{type Express,type RequestHandler,type Response} from 'express'
import {z} from 'zod'
import type {PoolClient} from 'pg'
import {adminKeys} from './admin.js'
import {veiled} from './anonymous.js'
import {db,fold} from './db.js'
import type {QueryResultRow} from 'pg'
import {removeAccount} from './safety.js'

const uuid=z.uuid()
const words=(max:number)=>z.string().trim().max(max).refine(s=>s.isWellFormed() && !s.includes('\0'))
export const why=words(500).pipe(z.string().min(3,'write a short reason'))
const given=z.object({reason:why})
const missing=(res:Response)=>res.status(404).json({error:'this page is no longer available'})
type Entry={action:string,kind:'story'|'comment'|'account'|'report',id:string,name:string,reason?:string,previous?:object}

/** Runs an administrator's change and writes it down in the same step, so neither happens alone. */
export async function moderate<T>(res:Response,work:(c:PoolClient,log:(e:Entry)=>Promise<unknown>)=>Promise<T>){
  const c=await db.connect()
  try{
    await c.query('BEGIN')
    const result=await work(c,e=>c.query(`INSERT INTO moderation_log(admin_id,admin_name,action,target_kind,target_id,target_name,reason,previous)
      SELECT id,username,$2,$3,$4,$5,$6,$7 FROM users WHERE id=$1`,[res.locals.uid,e.action,e.kind,e.id,e.name,e.reason??'',e.previous??{}]))
    await c.query('COMMIT')
    return result
  }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}
/** Closes the open reports about a story that is no longer shown. */
const settle=(c:PoolClient,post:string)=>c.query("UPDATE reports SET resolved_at=now(),outcome='resolved' WHERE post_id=$1 AND resolved_at IS NULL",[post])

const tables=`reports r JOIN users accused ON accused.id=r.user_id
  LEFT JOIN users reporter ON reporter.id=r.reporter_id
  LEFT JOIN posts p ON p.id=r.post_id LEFT JOIN comments c ON c.id=r.comment_id
  CROSS JOIN LATERAL (SELECT ${veiled('r')} AS anonymous) x`
// Who wrote an anonymous story takes a reason and an entry in the history. See /admin/stories/:id/writer.
const named=(value:string)=>`CASE WHEN NOT x.anonymous THEN ${value} END`
const nobody='Anonymous'
// A report about something its writer already deleted needs no attention.
const gone='((r.post_id IS NOT NULL AND p.deleted_at IS NOT NULL AND p.hidden_at IS NULL) OR (r.comment_id IS NOT NULL AND c.deleted_at IS NOT NULL))'
const status=`CASE WHEN r.resolved_at IS NOT NULL THEN coalesce(r.outcome,'resolved') WHEN ${gone} THEN 'resolved'
  WHEN r.reviewing_at IS NOT NULL THEN 'reviewing' ELSE 'pending' END`
export const openReports=`FROM ${tables} WHERE r.resolved_at IS NULL AND NOT ${gone}`
const place=z.tuple([z.iso.datetime(),uuid])
const pack=(value:unknown)=>Buffer.from(JSON.stringify(value)).toString('base64url')
function unpack<T>(raw:unknown,shape:z.ZodType<T>){
  if(raw===undefined)return undefined
  let data:unknown
  try{data=JSON.parse(Buffer.from(z.string().max(200).parse(raw),'base64url').toString())}catch{data=null}
  return shape.parse(data)
}
const size=20

export function moderation(app:Express,{signedIn,adminOnly,ended}:{signedIn:RequestHandler,adminOnly:RequestHandler,ended:(res:Response)=>void}){
  const small=express.json({limit:'6kb'})

  app.get('/admin/reports',signedIn,adminOnly,async(req,res)=>{
    const query=z.object({status:z.enum(['pending','reviewing','resolved','dismissed']).default('pending'),q:words(100).default('')}).parse(req.query)
    const after=unpack(req.query.cursor,place)
    const open=query.status==='pending'||query.status==='reviewing'
    // The longest wait comes first. Closed reports start with the newest.
    const time=open?'r.created_at':'coalesce(r.resolved_at,p.deleted_at,c.deleted_at,r.created_at)::timestamptz(3)',dir=open?['>','ASC']:['<','DESC']
    const {rows}=await db.query(`SELECT r.id,r.reason,r.details,r.created_at,r.post_id,r.comment_id,r.resolved_at,${time} AS at,${status} AS status,x.anonymous,
        ${named('accused.id')} AS user_id,${named('accused.username')} AS username,${named('accused.display_name')} AS display_name,${named('accused.created_at')} AS joined_at,
        ${named('accused.suspended_at IS NOT NULL')} AS suspended,${named('accused.email_key=ANY($5::text[])')} AS is_admin,
        ${named('(SELECT count(*)::int FROM posts WHERE user_id=accused.id AND deleted_at IS NULL AND NOT is_anonymous)')} AS post_count,
        ${named(`(SELECT count(*)::int FROM reports o WHERE o.user_id=accused.id AND NOT ${veiled('o')})`)} AS report_count,
        ${named("(SELECT count(*)::int FROM moderation_log m WHERE m.target_name=accused.username AND m.target_kind<>'report')")} AS action_count,
        p.hidden_at IS NOT NULL AS hidden,${gone} AS gone,
        reporter.username AS reporter,left(coalesce(c.body,p.body),600) AS excerpt
      FROM ${tables} WHERE ${status}=$1
        AND ($2='' OR strpos(${fold(`concat_ws(' ',${named('accused.username')},${named('accused.display_name')},reporter.username,r.details,left(coalesce(c.body,p.body),600))`)},${fold('$2::text')})>0)
        AND ($3::timestamptz IS NULL OR (${time},r.id)${dir[0]}($3,$4::uuid))
      ORDER BY ${time} ${dir[1]},r.id ${dir[1]} LIMIT ${size+1}`,[query.status,query.q,after?.[0]??null,after?.[1]??null,adminKeys])
    const last=rows[size-1]
    res.json({reports:rows.slice(0,size).map(({at,...r})=>r),next_cursor:rows.length>size?pack([last.at,last.id]):null})
  })
  // A decision covers the reports about the same thing that the administrator had in front of them,
  // named one by one. A complaint they have not read stays open, wherever it waits.
  app.post('/admin/reports/:id/status',signedIn,adminOnly,small,async(req,res)=>{
    const id=uuid.parse(req.params.id)
    const open=z.enum(['pending','reviewing'])
    const seen=z.array(z.object({id:uuid,status:open})).max(200).default([])
    const {status:next,reason,seen:read}=z.discriminatedUnion('status',[
      z.object({status:z.literal('reviewing'),reason:words(500).default(''),seen}),
      z.object({status:z.enum(['resolved','dismissed']),reason:why,seen})
    ]).parse(req.body)
    const ids=[...new Set([id,...read.map(r=>r.id)])].sort()
    const done=await moderate(res,async(c,log)=>{
      const {rows}:{rows:QueryResultRow[]}=await c.query(`SELECT r.id,r.user_id,r.post_id,r.comment_id,r.resolved_at,CASE WHEN r.reviewing_at IS NULL THEN 'pending' ELSE 'reviewing' END AS status,
          CASE WHEN ${veiled('r')} THEN '${nobody}' ELSE u.username END AS username
        FROM reports r JOIN users u ON u.id=r.user_id WHERE r.id=ANY($1::uuid[]) ORDER BY r.id FOR UPDATE OF r`,[ids])
      const t=rows.find(r=>r.id===id)
      if(!t || rows.length!==ids.length || (next==='reviewing' && t.status==='reviewing'))return false
      // All of them are about one thing, and none has moved on since it was read.
      if(rows.some(r=>r.resolved_at || r.user_id!==t.user_id || r.post_id!==t.post_id || r.comment_id!==t.comment_id
        || r.status!==(read.find(s=>s.id===r.id)?.status??r.status)))return false
      await c.query(`UPDATE reports SET ${next==='reviewing'?'reviewing_at=coalesce(reviewing_at,now())':'resolved_at=now(),outcome=$2::text'}
        WHERE id=ANY($1::uuid[]) AND $2::text IS NOT NULL`,[ids,next])
      await log({action:'report_'+next,kind:'report',id,name:t.username,reason,previous:{status:t.status,reports:rows.map(r=>({id:r.id,status:r.status}))}})
      return true
    })
    if(!done){res.status(409).json({code:'already_done',error:'These reports have changed since you opened this list.'});return}
    res.sendStatus(204)
  })

  app.get('/admin/hidden',signedIn,adminOnly,async(req,res)=>{
    const after=unpack(req.query.cursor,place)
    const {rows}=await db.query(`SELECT p.id,p.hidden_at,p.created_at,left(p.body,600) AS excerpt,p.is_anonymous,CASE WHEN NOT p.is_anonymous THEN u.username END AS username,
        (SELECT reason FROM moderation_log m WHERE m.target_id=p.id AND m.action='hide_story' ORDER BY m.id DESC LIMIT 1) AS reason
      FROM posts p JOIN users u ON u.id=p.user_id WHERE p.hidden_at IS NOT NULL AND ($1::timestamptz IS NULL OR (p.hidden_at,p.id)<($1,$2::uuid))
      ORDER BY p.hidden_at DESC,p.id DESC LIMIT ${size+1}`,[after?.[0]??null,after?.[1]??null])
    const last=rows[size-1]
    res.json({stories:rows.slice(0,size),next_cursor:rows.length>size?pack([last.hidden_at,last.id]):null})
  })
  const visibility:RequestHandler=async(req,res)=>{
    const id=uuid.parse(req.params.id),{reason}=given.parse(req.body),hide=req.method==='POST'
    const found=await moderate(res,async(c,log)=>{
      // Their account may be closing right now. Wait for that, then look.
      await c.query('SELECT 1 FROM users WHERE id=(SELECT user_id FROM posts WHERE id=$1) FOR SHARE',[id])
      const {rows:[p]}=await c.query(`SELECT p.deleted_at,p.hidden_at,CASE WHEN p.is_anonymous THEN '${nobody}' ELSE u.username END AS username,u.delete_after IS NOT NULL AS leaving
        FROM posts p JOIN users u ON u.id=p.user_id WHERE p.id=$1 FOR UPDATE OF p`,[id])
      if(!p || (p.deleted_at && !p.hidden_at))return 'missing'
      if(hide===!!p.hidden_at)return 'same'
      await c.query(hide?'UPDATE posts SET deleted_at=now(),hidden_at=now(),pinned_at=NULL WHERE id=$1':
        // It stays out of sight while its writer's account waits to be deleted, and returns if they do.
        p.leaving?'UPDATE posts SET hidden_at=NULL,closed_at=now() WHERE id=$1':'UPDATE posts SET deleted_at=NULL,hidden_at=NULL WHERE id=$1',[id])
      if(hide)await settle(c,id)
      await log({action:hide?'hide_story':'restore_story',kind:'story',id,name:p.username,reason,previous:{hidden:!hide}})
      return 'done'
    })
    if(found==='missing'){missing(res);return}
    if(found==='same'){res.status(409).json({code:'already_done',error:hide?'That story is already hidden.':'That story is already visible.'});return}
    res.sendStatus(204)
  }
  app.post('/admin/posts/:id/hidden',signedIn,adminOnly,small,visibility)
  app.delete('/admin/posts/:id/hidden',signedIn,adminOnly,small,visibility)

  const suspension:RequestHandler=async(req,res)=>{
    const id=uuid.parse(req.params.id),{reason}=given.parse(req.body),suspend=req.method==='POST'
    const found=await moderate(res,async(c,log)=>{
      const {rows:[u]}=await c.query('SELECT username,suspended_at,email_key=ANY($2::text[]) AS is_admin FROM users WHERE id=$1 FOR UPDATE',[id,adminKeys])
      if(!u)return 'missing'
      if(u.is_admin)return 'admin'
      if(suspend===!!u.suspended_at)return 'same'
      // Ending existing sessions keeps old cookies from working after a restore.
      await c.query('UPDATE users SET suspended_at=CASE WHEN $2 THEN now() END,session_version=session_version+1 WHERE id=$1',[id,suspend])
      await log({action:suspend?'suspend_account':'restore_account',kind:'account',id,name:u.username,reason,previous:{suspended:!suspend}})
      return 'done'
    })
    if(found==='missing'){missing(res);return}
    if(found==='admin'){res.status(400).json({error:'administrator accounts cannot be suspended'});return}
    if(found==='same'){res.status(409).json({code:'already_done',error:suspend?'That account is already suspended.':'That account is not suspended.'});return}
    res.sendStatus(204)
  }
  app.post('/admin/users/:id/suspension',signedIn,adminOnly,small,suspension)
  app.delete('/admin/users/:id/suspension',signedIn,adminOnly,small,suspension)

  // Use the immutable ID so a stale page cannot remove a replacement account.
  app.delete('/admin/users/:id',signedIn,adminOnly,small,async(req,res)=>{
    const id=uuid.parse(req.params.id),{reason}=given.parse(req.body)
    const done=await moderate(res,async(c,log)=>{
      const {rows:[u]}=await c.query(`SELECT username,suspended_at IS NOT NULL AS suspended,(SELECT count(*)::int FROM posts WHERE user_id=users.id AND deleted_at IS NULL AND NOT is_anonymous) AS posts
        FROM users WHERE id=$1 FOR UPDATE`,[id])
      if(!u)return false
      await log({action:'delete_account',kind:'account',id,name:u.username,reason,previous:{suspended:u.suspended,posts:u.posts}})
      return removeAccount(id,c)
    })
    if(!done){missing(res);return}
    if(id===res.locals.uid)ended(res)
    res.sendStatus(204)
  })

  // The one way to learn who wrote an anonymous story. The history keeps who looked and why, not the name.
  app.post('/admin/stories/:id/writer',signedIn,adminOnly,small,async(req,res)=>{
    const id=uuid.parse(req.params.id),{reason}=given.parse(req.body)
    const person=await moderate(res,async(c,log)=>{
      const {rows:[u]}=await c.query(`SELECT u.id,u.username,u.display_name,u.created_at,u.suspended_at IS NOT NULL AS suspended,u.email_key=ANY($2::text[]) AS is_admin,
          (SELECT count(*)::int FROM reports r WHERE r.user_id=u.id) AS report_count
        FROM posts p JOIN users u ON u.id=p.user_id WHERE p.id=$1 AND p.is_anonymous`,[id,adminKeys])
      if(u)await log({action:'see_writer',kind:'story',id,name:nobody,reason})
      return u
    })
    if(!person){missing(res);return}
    res.json(person)
  })

  app.get('/admin/history',signedIn,adminOnly,async(req,res)=>{
    const before=unpack(req.query.cursor,z.string().regex(/^\d{1,18}$/))
    const q=words(100).default('').parse(req.query.q)
    const {rows}=await db.query(`SELECT id::text,admin_name,action,target_kind,target_id,target_name,reason,previous,created_at FROM moderation_log
      WHERE ($1::bigint IS NULL OR id<$1) AND ($2='' OR strpos(${fold("concat_ws(' ',admin_name,target_name,reason)")},${fold('$2::text')})>0)
      -- The plain name would sort the text version of the number above, where 99 comes after 100.
      ORDER BY moderation_log.id DESC LIMIT ${size+1}`,[before??null,q])
    res.json({actions:rows.slice(0,size),next_cursor:rows.length>size?pack(rows[size-1].id):null})
  })
}
/** An administrator removes someone else's story or comment for good. */
export async function removeContent(res:Response,kind:'story'|'comment',id:string,body:unknown,post?:string){
  const {reason}=given.parse(body)
  return moderate(res,async(c,log)=>{
    const {rows:[x]}=kind==='story'?
      await c.query('UPDATE posts p SET deleted_at=now(),hidden_at=NULL FROM users u WHERE u.id=p.user_id AND p.id=$1 AND p.deleted_at IS NULL RETURNING CASE WHEN p.is_anonymous THEN \'Anonymous\' ELSE u.username END AS username',[id]):
      await c.query(`UPDATE comments c SET deleted_at=now() FROM users u,posts p WHERE u.id=c.user_id AND p.id=c.post_id AND c.id=$1 AND c.post_id=$2
        AND c.deleted_at IS NULL AND p.deleted_at IS NULL RETURNING CASE WHEN p.is_anonymous AND p.user_id=c.user_id THEN '${nobody}' ELSE u.username END AS username`,[id,post])
    if(!x)return false
    if(kind==='story')await settle(c,id)
    else await c.query("UPDATE reports SET resolved_at=now(),outcome='resolved' WHERE comment_id=$1 AND resolved_at IS NULL",[id])
    await log({action:'delete_'+kind,kind,id,name:x.username,reason,previous:{visible:true}})
    return true
  })
}
