import express,{type Express,type RequestHandler,type Response} from 'express'
import bcrypt from 'bcrypt'
import {z} from 'zod'
import {db} from './db.js'
import {isAdminKey} from './admin.js'

const uuid=z.uuid()
const missing=(res:Response)=>res.status(404).json({error:'this page is no longer available'})
const report=z.object({
  kind:z.enum(['post','comment','member']),id:uuid,
  reason:z.enum(['spam','harassment','hate','sexual','danger','copied','other'],'choose a reason'),
  details:z.string().trim().max(500).refine(s=>s.isWellFormed() && !s.includes('\0')).default('')
})
const removal=z.object({username:z.string().max(40),password:z.string().max(200).default('')})
// Reports about content that is already gone need no attention.
export const openReports=`FROM reports r JOIN users accused ON accused.id=r.user_id
  LEFT JOIN users reporter ON reporter.id=r.reporter_id
  LEFT JOIN posts p ON p.id=r.post_id LEFT JOIN comments c ON c.id=r.comment_id
  WHERE r.resolved_at IS NULL AND (r.post_id IS NULL OR p.deleted_at IS NULL)
    AND (r.comment_id IS NULL OR c.deleted_at IS NULL)`

/** Removes the account, its content by cascade, and any codes sent to its mailbox. */
export async function removeAccount(id:string){
  const {rowCount}=await db.query(`WITH removed AS (
      DELETE FROM users WHERE id=$1 RETURNING email_key
    ), cleared AS (
      DELETE FROM email_challenges WHERE email_key IN (SELECT email_key FROM removed)
    ) SELECT 1 FROM removed`,[id])
  return !!rowCount
}

export function safety(app:Express,o:{signedIn:RequestHandler,adminOnly:RequestHandler,limit:(n:number)=>RequestHandler,endSession:(res:Response)=>void}){
  const {signedIn,adminOnly,limit}=o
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
  app.get('/admin/reports',signedIn,adminOnly,async(_req,res)=>{
    // Take the time first. Anything newer than the list has not been seen.
    const {rows:[{now}]}=await db.query('SELECT now()::timestamptz(3) AS now')
    const {rows}=await db.query(`SELECT r.id,r.reason,r.details,r.created_at,r.post_id,r.comment_id,
        accused.username,reporter.username AS reporter,left(coalesce(c.body,p.body),240) AS excerpt
      ${openReports} ORDER BY r.created_at,r.id LIMIT 50`)
    res.json({reports:rows,as_of:now})
  })
  // Closing a report closes every open report about the same thing that was in the
  // administrator's list. One that is already closed must not close a later complaint.
  app.post('/admin/reports/:id/close',signedIn,adminOnly,small,async(req,res)=>{
    const {as_of}=z.object({as_of:z.iso.datetime().optional()}).parse(req.body??{})
    const {rowCount}=await db.query(`WITH t AS (SELECT * FROM reports WHERE id=$1 AND resolved_at IS NULL FOR UPDATE)
      UPDATE reports r SET resolved_at=now() FROM t
      WHERE r.resolved_at IS NULL AND r.user_id=t.user_id AND (r.id=t.id OR r.created_at<=coalesce($2::timestamptz,now()))
        AND r.post_id IS NOT DISTINCT FROM t.post_id AND r.comment_id IS NOT DISTINCT FROM t.comment_id`,[uuid.parse(req.params.id),as_of??null])
    if(!rowCount){res.status(404).json({error:'That report was already handled.'});return}
    res.sendStatus(204)
  })

  // Everything a member gave us or did. Columns are listed so secrets stay out.
  app.get('/me/export',signedIn,limit(10),async(_req,res)=>{
    const list=async(sql:string)=>(await db.query(sql,[res.locals.uid])).rows
    const [account]=await list(`SELECT username,display_name,email,created_at,email_verified_at,google_sub IS NOT NULL AS google_connected,
      headline,about,location,website,writer AS details,theme,to_char(dob,'YYYY-MM-DD') AS date_of_birth,show_birthday,show_replies,home_feed,notify_likes,notify_comments,notify_follows,
      encode(avatar,'base64') AS photo_jpeg_base64,encode(cover_photo,'base64') AS cover_jpeg_base64 FROM users WHERE id=$1`)
    const data={
      exported_at:new Date().toISOString(),account,
      posts:await list(`SELECT id,body,tags,created_at,deleted_at,round(score/20,2)::float8 AS score_out_of_5,used_voice,pinned_at FROM posts WHERE user_id=$1 ORDER BY created_at`),
      comments:await list('SELECT id,post_id,reply_to,body,created_at,deleted_at FROM comments WHERE user_id=$1 ORDER BY created_at'),
      saved_posts:await list('SELECT post_id,saved_at FROM bookmarks WHERE user_id=$1 ORDER BY saved_at'),
      likes:await list('SELECT post_id,created_at FROM likes WHERE user_id=$1 ORDER BY created_at'),
      following:await list('SELECT u.username,f.created_at FROM follows f JOIN users u ON u.id=f.following_id WHERE f.follower_id=$1 ORDER BY f.created_at'),
      appreciated:await list('SELECT u.username FROM appreciations a JOIN users u ON u.id=a.recipient_id WHERE a.giver_id=$1 ORDER BY u.username'),
      blocked:await list('SELECT u.username,b.created_at FROM blocks b JOIN users u ON u.id=b.blocked_id WHERE b.blocker_id=$1 ORDER BY b.created_at'),
      reports_you_sent:await list('SELECT post_id,comment_id,reason,details,created_at FROM reports WHERE reporter_id=$1 ORDER BY created_at')
    }
    res.attachment('scarr-my-data.json').type('json').send(JSON.stringify(data,null,2))
  })

  app.delete('/me',signedIn,limit(12),small,async(req,res)=>{
    const {username,password}=removal.parse(req.body)
    const {rows:[user]}=await db.query('SELECT username,password_hash FROM users WHERE id=$1',[res.locals.uid])
    if(!user || username.trim().toLowerCase()!==user.username){res.status(400).json({error:'type your username exactly to confirm'});return}
    if(user.password_hash && !await bcrypt.compare(password,user.password_hash)){
      res.status(400).json({error:'that password is incorrect'});return
    }
    await removeAccount(res.locals.uid)
    o.endSession(res)
    res.sendStatus(204)
  })
}
