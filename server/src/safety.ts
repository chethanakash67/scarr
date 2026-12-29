import express,{type Express,type RequestHandler,type Response} from 'express'
import bcrypt from 'bcrypt'
import {z} from 'zod'
import type {Pool,PoolClient} from 'pg'
import {db} from './db.js'
import {codeMatches,issue} from './identity.js'
import {isAdminKey} from './admin.js'
import {leaveLater} from './leaving.js'

const uuid=z.uuid()
const missing=(res:Response)=>res.status(404).json({error:'this page is no longer available'})
const report=z.object({
  kind:z.enum(['post','comment','member']),id:uuid,
  reason:z.enum(['spam','harassment','hate','impersonation','misleading','privacy','inappropriate','other',
    // Offered before. A page opened before an update can still send these.
    'sexual','danger','copied'],'choose a reason'),
  details:z.string().trim().max(500).refine(s=>s.isWellFormed() && !s.includes('\0')).default('')
})
const removal=z.object({username:z.string().max(40),password:z.string().max(200).default(''),
  // Pages opened before there was a choice send nothing. They promised to delete at once.
  when:z.enum(['now','later']).default('now'),
  challenge_id:z.uuid().optional(),code:z.string().regex(/^\d{6}$/,'enter your six-digit code').optional()})
/** Removes the account, its content by cascade, and any codes sent to its mailbox. */
export async function removeAccount(id:string,on:Pool|PoolClient=db,onlyIfDue=false){
  const {rowCount}=await on.query(`WITH removed AS (
      DELETE FROM users WHERE id=$1 ${onlyIfDue?'AND delete_after<=now()':''} RETURNING email_key
    ), cleared AS (
      DELETE FROM email_challenges WHERE email_key IN (SELECT email_key FROM removed)
    ) SELECT 1 FROM removed`,[id])
  return !!rowCount
}

type Part={body:string,tags?:string[],used_voice?:boolean}
type Choices=Partial<Record<'type'|'related'|'anonymous'|'sharing',string|null>>
/** The words and choices of a draft. Typing and speech timings, and what keeps devices in step, stay out. */
function exported(row?:{updated_at:string,content:Part & {picked?:Partial<Record<keyof Choices,[string|null,number]>>,others?:(Part & Choices)[]}}){
  if(!row)return null
  const {picked={},others=[],...main}=row.content
  const part=(d:Part,c:Choices)=>({body:d.body,tags:d.tags??[],experience_type:c.type??null,answers_post_id:c.related??null,
    anonymous:c.anonymous==='yes',allow_sharing:c.sharing==='yes',dictated:!!d.used_voice})
  return {...part(main,{type:picked.type?.[0],related:picked.related?.[0],anonymous:picked.anonymous?.[0],sharing:picked.sharing?.[0]}),
    updated_at:row.updated_at,other_versions:others.map(v=>part(v,v))}
}

export function safety(app:Express,o:{signedIn:RequestHandler,secret:string,limit:(n:number)=>RequestHandler,endSession:(res:Response)=>void}){
  const {signedIn,limit}=o
  const small=express.json({limit:'6kb'})

  app.get('/me/blocks',signedIn,async(_req,res)=>{
    const {rows}=await db.query(`SELECT u.id,u.username,u.display_name,u.avatar_version
      FROM blocks b JOIN users u ON u.id=b.blocked_id WHERE b.blocker_id=$1 ORDER BY b.created_at DESC,u.username`,[res.locals.uid])
    res.json({people:rows})
  })
  const block:RequestHandler=async(req,res)=>{
    const uid=res.locals.uid,target=uuid.parse(req.params.id)
    if(req.method==='DELETE'){
      await db.query('DELETE FROM blocks WHERE blocker_id=$1 AND blocked_id=$2',[uid,target])
      res.sendStatus(204);return
    }
    if(uid===target){res.status(400).json({error:'you cannot block yourself'});return}
    if(res.locals.isAdmin){res.status(400).json({error:'administrators can suspend an account instead'});return}
    const {rows:[person]}=await db.query('SELECT email_key FROM users WHERE id=$1',[target])
    if(!person){missing(res);return}
    if(isAdminKey(person.email_key)){res.status(400).json({error:'administrator accounts cannot be blocked'});return}
    await db.query(`WITH ended AS (
        DELETE FROM follows WHERE (follower_id=$1 AND following_id=$2) OR (follower_id=$2 AND following_id=$1)
      ) INSERT INTO blocks(blocker_id,blocked_id) VALUES($1,$2) ON CONFLICT DO NOTHING`,[uid,target])
    res.sendStatus(204)
  }
  const blockLimit=limit(60)
  app.post('/accounts/:id/block',signedIn,blockLimit,block)
  app.delete('/accounts/:id/block',signedIn,blockLimit,block)

  app.post('/reports',signedIn,limit(20),small,async(req,res)=>{
    const {kind,id,reason,details}=report.parse(req.body)
    const {rows:[target]}=await db.query({
      post:'SELECT user_id,id AS post_id,NULL::uuid AS comment_id FROM posts WHERE id=$1 AND deleted_at IS NULL',
      comment:`SELECT c.user_id,c.post_id,c.id AS comment_id FROM comments c JOIN posts p ON p.id=c.post_id
        WHERE c.id=$1 AND c.deleted_at IS NULL AND p.deleted_at IS NULL`,
      member:'SELECT id AS user_id,NULL::uuid AS post_id,NULL::uuid AS comment_id FROM users WHERE id=$1'
    }[kind],[id])
    if(!target){missing(res);return}
    if(target.user_id===res.locals.uid){res.status(400).json({error:'you cannot report yourself'});return}
    // A second report of the same thing changes nothing while the first is open. Say so,
    // and show what administrators have. The first may be handled just before we look.
    const what=[res.locals.uid,target.user_id,target.post_id,target.comment_id]
    for(let i=0;i<3;i++){
      const added=await db.query(`INSERT INTO reports(reporter_id,user_id,post_id,comment_id,reason,details)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,[...what,reason,details])
      if(added.rowCount){res.sendStatus(204);return}
      const {rows:[first]}=await db.query(`SELECT reason,details FROM reports WHERE reporter_id=$1 AND user_id=$2
        AND post_id IS NOT DISTINCT FROM $3 AND comment_id IS NOT DISTINCT FROM $4 AND resolved_at IS NULL`,what)
      if(first){res.json({already:first});return}
    }
    res.status(409).json({error:'your report could not be saved. try again.'})
  })
  // Everything a member gave us or did. Columns are listed so secrets stay out.
  app.get('/me/export',signedIn,limit(10),async(_req,res)=>{
    const list=async(sql:string)=>(await db.query(sql,[res.locals.uid])).rows
    const [account]=await list(`SELECT username,display_name,email,created_at,email_verified_at,google_sub IS NOT NULL AS google_connected,
      headline,about,location,website,writer AS details,theme,to_char(dob,'YYYY-MM-DD') AS date_of_birth,show_birthday,show_replies,home_feed,notify_likes,notify_comments,notify_follows,notify_been,
      encode(avatar,'base64') AS photo_jpeg_base64,encode(cover_photo,'base64') AS cover_jpeg_base64 FROM users WHERE id=$1`)
    const data={
      exported_at:new Date().toISOString(),account,
      posts:await list(`SELECT id,body,tags,experience_type,related_to AS answers_post_id,created_at,deleted_at,is_anonymous,share_at AS sharing_allowed_at,share_ended_at AS sharing_stopped_at,CASE WHEN NOT score_breakdown ? 'insufficient' THEN round(score/20,2)::float8 END AS score_out_of_5,score_version,used_voice,pinned_at FROM posts WHERE user_id=$1 ORDER BY created_at`),
      comments:await list('SELECT id,post_id,reply_to,body,created_at,deleted_at FROM comments WHERE user_id=$1 ORDER BY created_at'),
      saved_posts:await list('SELECT post_id,saved_at FROM bookmarks WHERE user_id=$1 ORDER BY saved_at'),
      likes:await list('SELECT post_id,created_at FROM likes WHERE user_id=$1 ORDER BY created_at'),
      been_there:await list('SELECT post_id,created_at FROM been_there WHERE user_id=$1 ORDER BY created_at'),
      draft:exported((await list('SELECT content,updated_at FROM drafts WHERE user_id=$1 AND content IS NOT NULL'))[0]),
      following:await list('SELECT u.username,f.created_at FROM follows f JOIN users u ON u.id=f.following_id WHERE f.follower_id=$1 ORDER BY f.created_at'),
      appreciated:await list('SELECT u.username FROM appreciations a JOIN users u ON u.id=a.recipient_id WHERE a.giver_id=$1 ORDER BY u.username'),
      blocked:await list('SELECT u.username,b.created_at FROM blocks b JOIN users u ON u.id=b.blocked_id WHERE b.blocker_id=$1 ORDER BY b.created_at'),
      reports_you_sent:await list('SELECT post_id,comment_id,reason,details,created_at FROM reports WHERE reporter_id=$1 ORDER BY created_at')
    }
    res.attachment('scarr-my-data.json').type('json').send(JSON.stringify(data,null,2))
  })

  // Someone who only signs in with Google has no password to confirm with. A code goes to their address.
  app.post('/me/delete/code',signedIn,limit(12),async(_req,res)=>{
    const {rows:[user]}=await db.query('SELECT id,username,email,password_hash,session_version FROM users WHERE id=$1',[res.locals.uid])
    if(user.password_hash){res.status(409).json({error:'Confirm with your password instead.'});return}
    await issue(res,o.secret,user.email,'delete',undefined,user)
  })
  // The account always comes from the session. Asking twice is safe: the second request is signed out.
  app.delete('/me',signedIn,limit(12),small,async(req,res)=>{
    const {username,password,when,challenge_id,code}=removal.parse(req.body)
    const {rows:[user]}=await db.query('SELECT username,password_hash,session_version FROM users WHERE id=$1',[res.locals.uid])
    if(!user || username.trim().toLowerCase()!==user.username){res.status(400).json({error:'type your username exactly to confirm'});return}
    if(user.password_hash && !await bcrypt.compare(password,user.password_hash)){
      res.status(400).json({error:'that password is incorrect'});return
    }
    if(!user.password_hash && !(challenge_id && code && await codeMatches(o.secret,challenge_id,code,res.locals.uid,user.session_version))){
      res.status(400).json({code:'code_needed',error:code?'that code is invalid or expired. request a new code if needed.':'confirm with the code from your email'});return
    }
    if(when==='later'){
      const until=await leaveLater(res.locals.uid)
      o.endSession(res)
      if(until)res.json({until})
      else res.status(409).json({error:'this account is already waiting to be deleted'})
      return
    }
    await removeAccount(res.locals.uid)
    o.endSession(res)
    res.sendStatus(204)
  })
}
