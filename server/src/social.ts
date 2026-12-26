import type { Express, RequestHandler, Response } from 'express'
import express from 'express'
import {z} from 'zod'
import {blockedBetween,db,hasBlocked,unblocked} from './db.js'

const name=z.string().toLowerCase().regex(/^[a-z0-9_]{3,24}$/)
const uuid=z.uuid()
const comment=z.object({body:z.string().trim().refine(v=>v.isWellFormed() && !v.includes('\0') && v.length>0 && [...v].length<=1000,'write 1 to 1,000 characters')})
const page=z.object({cursor:z.string().max(180).optional()})
const threadCursor=z.tuple([z.iso.datetime(),uuid])
const missing=(res:Response)=>res.status(404).json({error:'this page is no longer available'})

// A single explicit public projection for the account panel and public profiles.
export async function profile(target:{id:string}|{username:string},viewer?:string){
  const byId='id' in target
  const {rows}=await db.query(`
    SELECT u.id,u.username,u.display_name,u.avatar_version,u.created_at,u.headline,u.about,u.location,u.website,u.theme,u.cover_version,u.writer,u.show_replies,
      CASE WHEN u.show_birthday THEN to_char(u.dob,'FMMonth FMDD') END AS birthday,
      (SELECT count(*)::int FROM appreciations WHERE recipient_id=u.id) AS appreciation_count,
      EXISTS(SELECT 1 FROM appreciations WHERE recipient_id=u.id AND giver_id=$2) AS appreciated_by_me,
      count(p.id)::int AS post_count,
      round(avg(p.score))::int AS average_score,
      (SELECT count(*)::int FROM follows WHERE following_id=u.id) AS follower_count,
      (SELECT count(*)::int FROM follows WHERE follower_id=u.id) AS following_count,
      EXISTS(SELECT 1 FROM follows WHERE following_id=u.id AND follower_id=$2) AS followed_by_me,
      EXISTS(SELECT 1 FROM blocks WHERE blocker_id=$2 AND blocked_id=u.id) AS blocked_by_me
    FROM users u LEFT JOIN posts p ON p.user_id=u.id AND p.deleted_at IS NULL
    WHERE ${byId?'u.id':'u.username'}=$1 GROUP BY u.id`,
    [byId?target.id:target.username,viewer??null])
  return rows[0]??null
}

export function social(app:Express, signedIn:RequestHandler, limit:(n:number)=>RequestHandler) {
  const followLimit=limit(90)
  const follow:RequestHandler=async(req,res)=>{
    const uid=res.locals.uid
    const {rows:[target]}=await db.query('SELECT id FROM users WHERE username=$1',[name.parse(req.params.username)])
    if(!target){missing(res);return}
    if(uid===target.id){res.status(400).json({error:'you cannot follow yourself'});return}
    if(await blockedBetween(uid,target.id)){missing(res);return}
    await db.query(req.method==='POST'?
      'INSERT INTO follows(follower_id,following_id) VALUES ($1,$2) ON CONFLICT DO NOTHING':
      'DELETE FROM follows WHERE follower_id=$1 AND following_id=$2',[uid,target.id])
    res.json(await profile({id:target.id},uid))
  }
  app.post('/users/:username/follow',signedIn,followLimit,follow)
  app.delete('/users/:username/follow',signedIn,followLimit,follow)

  const appreciate:RequestHandler=async(req,res)=>{
    const uid=res.locals.uid
    const target=uuid.parse(req.params.id)
    if(uid===target){res.status(400).json({error:'you cannot appreciate yourself'});return}
    if(await blockedBetween(uid,target)){missing(res);return}
    if(req.method==='POST'){
      await db.query('INSERT INTO appreciations(giver_id,recipient_id) SELECT $1,id FROM users WHERE id=$2 ON CONFLICT DO NOTHING',[uid,target])
    }else{
      await db.query('DELETE FROM appreciations WHERE giver_id=$1 AND recipient_id=$2',[uid,target])
    }
    const result=await profile({id:target},uid)
    if(!result){missing(res);return}
    res.json(result)
  }
  const appreciateLimit=limit(60)
  app.post('/accounts/:id/appreciation',signedIn,appreciateLimit,appreciate)
  app.delete('/accounts/:id/appreciation',signedIn,appreciateLimit,appreciate)

  for(const kind of ['followers','following']){
    app.get('/users/:username/'+kind,async(req,res)=>{
      const cursor=name.optional().parse(req.query.cursor)
      const {rows:[owner]}=await db.query('SELECT id FROM users WHERE username=$1',[name.parse(req.params.username)])
      if(!owner || await hasBlocked(owner.id,res.locals.uid)){missing(res);return}
      const [ownerKey,personKey]=kind==='followers'?['following_id','follower_id']:['follower_id','following_id']
      const {rows}=await db.query(`
        SELECT u.id,u.username,u.display_name,u.avatar_version,
          EXISTS(SELECT 1 FROM follows WHERE follower_id=$2 AND following_id=u.id) AS followed_by_me
        FROM follows f JOIN users u ON f.${personKey}=u.id
        WHERE f.${ownerKey}=$1 AND ($3::varchar IS NULL OR u.username>$3) AND ${unblocked('u.id','$2')}
        ORDER BY u.username LIMIT 21`,[owner.id,res.locals.uid??null,cursor??null])
      res.json({people:rows.slice(0,20),next_cursor:rows.length>20?rows[19].username:null})
    })
  }
  app.get('/writers',async(_req,res)=>{
    const {rows}=await db.query(`
      SELECT u.id,u.username,u.display_name,u.avatar_version, count(*)::int AS post_count,
        EXISTS(SELECT 1 FROM follows WHERE follower_id=$1 AND following_id=u.id) AS followed_by_me
      FROM posts p JOIN users u ON p.user_id=u.id
      WHERE p.deleted_at IS NULL AND u.id IS DISTINCT FROM $1::uuid AND ${unblocked('u.id','$1')}
      GROUP BY u.id ORDER BY max(p.created_at) DESC,u.username LIMIT 5`,[res.locals.uid??null])
    res.json(rows)
  })

  app.get('/posts/:id/comments',async(req,res)=>{
    const id=uuid.parse(req.params.id)
    const {cursor}=page.parse(req.query)
    let after
    if(cursor){
      let value:unknown
      try{value=JSON.parse(Buffer.from(cursor,'base64url').toString())}catch{value=null}
      after=threadCursor.parse(value)
    }
    const {rows:[post]}=await db.query(`SELECT (SELECT count(*)::int FROM comments WHERE post_id=p.id AND deleted_at IS NULL AND ${unblocked('user_id','$2')}) AS total
      FROM posts p WHERE id=$1 AND deleted_at IS NULL AND ${unblocked('p.user_id','$2')}`,[id,res.locals.uid??null])
    if(!post){missing(res);return}
    const {rows}=await db.query(`SELECT c.id,c.body,c.user_id,c.created_at,u.username,u.display_name
      FROM comments c JOIN users u ON u.id=c.user_id JOIN posts p ON p.id=c.post_id
      WHERE c.post_id=$1 AND c.deleted_at IS NULL AND p.deleted_at IS NULL
        AND ($2::timestamptz IS NULL OR (c.created_at,c.id)<($2,$3::uuid)) AND ${unblocked('c.user_id','$4')}
      ORDER BY c.created_at DESC,c.id DESC LIMIT 11`,[id,after?.[0]??null,after?.[1]??null,res.locals.uid??null])
    const next_cursor=rows.length>10?Buffer.from(JSON.stringify([rows[9].created_at,rows[9].id])).toString('base64url'):null
    res.json({comments:rows.slice(0,10),next_cursor,total:post.total})
  })
  app.post('/posts/:id/comments',signedIn,limit(45),express.json({limit:'12kb'}),async(req,res)=>{
    const {body}=comment.parse(req.body)
    const {rows}=await db.query(`
      WITH visible AS (SELECT id FROM posts WHERE id=$1 AND deleted_at IS NULL AND ${unblocked('user_id','$2')} FOR SHARE),
      added AS (INSERT INTO comments(post_id,user_id,body) SELECT id,$2,$3 FROM visible
                RETURNING id,user_id,body,created_at)
      SELECT added.*,u.username,u.display_name FROM added JOIN users u ON u.id=added.user_id`,
      [uuid.parse(req.params.id),res.locals.uid,body])
    if(!rows.length){missing(res);return}
    res.status(201).json(rows[0])
  })
  app.delete('/posts/:id/comments/:comment',signedIn,async(req,res)=>{
    const {rowCount}=await db.query(`UPDATE comments c SET deleted_at=now() FROM posts p
      WHERE c.id=$1 AND c.post_id=$2 AND (c.user_id=$3 OR $4::boolean) AND c.deleted_at IS NULL
      AND p.id=c.post_id AND p.deleted_at IS NULL`,[uuid.parse(req.params.comment),uuid.parse(req.params.id),res.locals.uid,!!res.locals.isAdmin])
    if(!rowCount){missing(res);return}
    res.sendStatus(204)
  })
}
