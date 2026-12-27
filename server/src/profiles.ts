import express,{type Express,type RequestHandler} from 'express'
import {z} from 'zod'
import {db} from './db.js'

const line=(max:number)=>z.string().trim().max(max).refine(s=>s.isWellFormed() && !/\p{Cc}/u.test(s),'use one line of text')
export const names=z.object({
  username:z.string().regex(/^[a-zA-Z0-9_]{3,24}$/,'use 3-24 letters, numbers or underscores without spaces').toLowerCase(),
  display_name:line(60).refine(s=>/[^\s\p{Cf}]/u.test(s),'enter your name')
})
const website=line(300).refine(s=>{
    if(!s)return true
    try{
      const url=new URL(s)
      return /^https?:\/\//i.test(s) && !url.username && !url.password
    }catch{return false}
  },'enter a full website address starting with https:// or http://')
const tags=(n:number)=>z.array(line(36).refine(s=>!!s && !s.includes(','))).max(n)
  .refine(list=>new Set(list.map(t=>t.toLowerCase())).size===list.length,'Remove repeated entries.')
const writer=z.object({
  pronouns:line(32),work:line(100),education:line(100),topics:tags(6),languages:tags(5),
  links:z.array(z.object({label:line(40).refine(Boolean,'Give the link a title.'),url:website.refine(Boolean,'Add a URL.')})).max(4)
})
// The username is only sent by members who still have to choose one.
const details=names.partial({username:true}).extend({
  headline:line(100),location:line(80),
  about:z.string().trim().max(600).refine(s=>s.isWellFormed() && !s.includes('\0')),
  website,writer:writer.optional(),cover:z.base64().max(699052).nullable().optional(),
  theme:z.enum(['clay','forest','ocean','plum']),
  photo:z.base64().max(174764).nullable().optional()
})
// Only what the member changed is sent, so an older form cannot undo newer choices.
const settings=z.object({
  dob:z.iso.date().refine(d=>d>='1900-01-01' && d<=new Date().toISOString().slice(0,10),'enter a valid birth date').nullable().optional(),
  show_birthday:z.boolean().optional(),show_replies:z.boolean().optional(),
  notify_likes:z.boolean().optional(),notify_comments:z.boolean().optional(),notify_follows:z.boolean().optional(),
  home_feed:z.enum(['for-you','following','latest','top']).optional()
})
export function profiles(app:Express,signedIn:RequestHandler,limit:(n:number)=>RequestHandler){
  app.get('/me/settings',signedIn,async(_req,res)=>{
    const {rows}=await db.query(`SELECT email,to_char(dob,'YYYY-MM-DD') AS dob,show_birthday,show_replies,home_feed,notify_likes,notify_comments,notify_follows,
      google_sub IS NOT NULL AS google_connected,password_hash IS NOT NULL AS password_set,needs_username
      FROM users WHERE id=$1`,[res.locals.uid])
    res.json(rows[0])
  })
  app.patch('/me/settings',signedIn,limit(40),express.json({limit:'4kb'}),async(req,res)=>{
    const s=settings.parse(req.body)
    // A birthday can only be shown while there is a date of birth.
    await db.query(`UPDATE users SET dob=CASE WHEN $9 THEN $2::date ELSE dob END,
      show_birthday=(CASE WHEN $9 THEN $2::date ELSE dob END) IS NOT NULL AND coalesce($3,show_birthday),home_feed=coalesce($4,home_feed),
      show_replies=coalesce($5,show_replies),notify_likes=coalesce($6,notify_likes),notify_comments=coalesce($7,notify_comments),notify_follows=coalesce($8,notify_follows) WHERE id=$1`,
      [res.locals.uid,s.dob??null,s.show_birthday,s.home_feed,s.show_replies,s.notify_likes,s.notify_comments,s.notify_follows,s.dob!==undefined])
    res.sendStatus(204)
  })
  app.patch('/me/profile',signedIn,limit(40),express.json({limit:'920kb'}),async(req,res)=>{
    const p=details.parse(req.body)
    const photo=p.photo==null?null:Buffer.from(p.photo,'base64')
    const cover=p.cover==null?null:Buffer.from(p.cover,'base64')
    const valid=(image:Buffer|null,max:number)=>!image || (image.length>=4 && image.length<=max && image.readUInt16BE(0)===0xffd8 && image.readUInt16BE(image.length-2)===0xffd9)
    if(!valid(photo,131072) || !valid(cover,524288)){
      res.status(400).json({error:'Use JPEG images up to 128 KB for your photo and 512 KB for your cover.'});return
    }
    const {rows:[current]}=await db.query('SELECT username,needs_username FROM users WHERE id=$1',[res.locals.uid])
    if(p.username!==undefined && p.username!==current.username && !current.needs_username){
      res.status(400).json({error:'Usernames can’t be changed. You can change your name instead.'});return
    }
    const {rows:[saved]}=await db.query(`UPDATE users SET username=CASE WHEN needs_username THEN coalesce($2::varchar,username) ELSE username END,display_name=$3,headline=$4,about=$5,location=$6,website=$7,
      theme=$8,needs_username=needs_username AND $2::varchar IS NULL,avatar=CASE WHEN $9 THEN $10::bytea ELSE avatar END,
      avatar_version=CASE WHEN NOT $9 THEN avatar_version WHEN $10::bytea IS NULL THEN NULL ELSE gen_random_uuid() END
      ,writer=coalesce($11::jsonb,writer),
      cover_photo=CASE WHEN $12 THEN $13::bytea ELSE cover_photo END,
      cover_version=CASE WHEN NOT $12 THEN cover_version WHEN $13::bytea IS NULL THEN NULL ELSE gen_random_uuid() END
      WHERE id=$1 RETURNING username`,[res.locals.uid,p.username,p.display_name,p.headline,p.about,p.location,p.website,p.theme,
        p.photo!==undefined,photo,p.writer,p.cover!==undefined,cover])
    res.json({username:saved.username})
  })
  app.get(['/avatars/:id/:version','/covers/:id/:version'],async(req,res)=>{
    const {rows}=await db.query(req.path.startsWith('/covers/')?
      'SELECT cover_photo AS avatar FROM users WHERE id=$1 AND cover_version=$2':
      'SELECT avatar FROM users WHERE id=$1 AND avatar_version=$2',
      [z.uuid().parse(req.params.id),z.uuid().parse(req.params.version)])
    if(!rows[0]?.avatar){res.sendStatus(404);return}
    // A new picture gets a new address, so browsers can keep this one.
    res.set({'Cache-Control':'private, max-age=31536000, immutable','Content-Type':'image/jpeg','Content-Security-Policy':"default-src 'none'; sandbox"}).send(rows[0].avatar)
  })
}
