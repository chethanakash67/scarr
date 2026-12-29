import type { Express, RequestHandler, Response } from 'express'
import {z} from 'zod'
import {staying} from './anonymous.js'
import {blockedBetween,db,fold,hasBlocked,unblocked} from './db.js'

const name=z.string().toLowerCase().regex(/^[a-z0-9_]{3,24}$/)
const uuid=z.uuid()
const people=z.object({
  q:z.string().trim().max(100).refine(s=>!s.includes('\0')).default('').transform(s=>s.replace(/^@/,'').trim()),
  cursor:z.string().regex(/^[0-2]:[a-z0-9_]{3,24}$/).optional()
})
const missing=(res:Response)=>res.status(404).json({error:'this page is no longer available'})

// A single explicit public projection for the account panel and public profiles.
export async function profile(target:{id:string}|{username:string},viewer?:string){
  const byId='id' in target
  const {rows}=await db.query(`
    SELECT u.id,u.username,u.display_name,u.avatar_version,u.created_at,u.headline,u.about,u.location,u.website,u.theme,u.cover_version,u.writer,u.show_replies,
      CASE WHEN u.show_birthday THEN to_char(u.dob,'FMMonth FMDD') END AS birthday,
      (SELECT count(*)::int FROM appreciations WHERE recipient_id=u.id) AS appreciation_count,
      EXISTS(SELECT 1 FROM appreciations WHERE recipient_id=u.id AND giver_id=$2) AS appreciated_by_me,
      -- Anonymous stories are not counted, not even for their writer, who may share this number.
      count(p.id) FILTER (WHERE NOT p.is_anonymous)::int AS post_count,
      -- Scores are private to the writer.
      CASE WHEN u.id=$2 THEN round(avg(p.score) FILTER (WHERE NOT p.score_breakdown ? 'insufficient')/20,2)::float8 END AS average_score,
      (SELECT count(*)::int FROM follows WHERE following_id=u.id AND ${staying('follower_id')}) AS follower_count,
      (SELECT count(*)::int FROM follows WHERE follower_id=u.id AND ${staying('following_id')}) AS following_count,
      EXISTS(SELECT 1 FROM follows WHERE following_id=u.id AND follower_id=$2) AS followed_by_me,
      EXISTS(SELECT 1 FROM blocks WHERE blocker_id=$2 AND blocked_id=u.id) AS blocked_by_me
    FROM users u LEFT JOIN posts p ON p.user_id=u.id AND p.deleted_at IS NULL
    WHERE ${byId?'u.id':'u.username'}=$1 AND u.delete_after IS NULL GROUP BY u.id`,
    [byId?target.id:target.username,viewer??null])
  return rows[0]??null
}

export function social(app:Express, signedIn:RequestHandler, limit:(n:number)=>RequestHandler) {
  const followLimit=limit(90)
  const follow:RequestHandler=async(req,res)=>{
    const uid=res.locals.uid
    const {rows:[target]}=await db.query('SELECT id FROM users WHERE username=$1 AND delete_after IS NULL',[name.parse(req.params.username)])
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
      await db.query('INSERT INTO appreciations(giver_id,recipient_id) SELECT $1,id FROM users WHERE id=$2 AND delete_after IS NULL ON CONFLICT DO NOTHING',[uid,target])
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
      const {rows:[owner]}=await db.query('SELECT id FROM users WHERE username=$1 AND delete_after IS NULL',[name.parse(req.params.username)])
      if(!owner || await hasBlocked(owner.id,res.locals.uid)){missing(res);return}
      const [ownerKey,personKey]=kind==='followers'?['following_id','follower_id']:['follower_id','following_id']
      const {rows}=await db.query(`
        SELECT u.id,u.username,u.display_name,u.avatar_version,
          EXISTS(SELECT 1 FROM follows WHERE follower_id=$2 AND following_id=u.id) AS followed_by_me
        FROM follows f JOIN users u ON f.${personKey}=u.id
        WHERE f.${ownerKey}=$1 AND ($3::varchar IS NULL OR u.username>$3) AND u.delete_after IS NULL AND ${unblocked('u.id','$2')}
        ORDER BY u.username LIMIT 21`,[owner.id,res.locals.uid??null,cursor??null])
      res.json({people:rows.slice(0,20),next_cursor:rows.length>20?rows[19].username:null})
    })
  }
  app.get('/writers',async(_req,res)=>{
    const {rows}=await db.query(`
      SELECT u.id,u.username,u.display_name,u.avatar_version, count(*)::int AS post_count,
        EXISTS(SELECT 1 FROM follows WHERE follower_id=$1 AND following_id=u.id) AS followed_by_me
      FROM posts p JOIN users u ON p.user_id=u.id
      WHERE p.deleted_at IS NULL AND NOT p.is_anonymous AND u.suspended_at IS NULL AND NOT u.needs_username AND u.id IS DISTINCT FROM $1::uuid AND ${unblocked('u.id','$1')}
      GROUP BY u.id ORDER BY max(p.created_at) DESC,u.username LIMIT 5`,[res.locals.uid??null])
    res.json(rows)
  })

  // Addresses for search engines. Everything here is already readable without an account.
  app.get('/public-pages',async(_req,res)=>{
    const {rows:[found]}=await db.query(`SELECT
      ARRAY(SELECT id FROM posts WHERE deleted_at IS NULL ORDER BY created_at DESC,id DESC LIMIT 40000) AS posts,
      ARRAY(SELECT username FROM users u WHERE suspended_at IS NULL AND NOT needs_username
        AND EXISTS(SELECT 1 FROM posts WHERE user_id=u.id AND deleted_at IS NULL AND NOT is_anonymous) ORDER BY username LIMIT 9000) AS people`)
    res.json(found)
  })

  // Finds members by public name or username. Email addresses are never searched or returned.
  app.get('/people',async(req,res)=>{
    const {q,cursor}=people.parse(req.query)
    if(!q){res.json({people:[],next_cursor:null});return}
    const [rank,after]=cursor?[Number(cursor[0]),cursor.slice(2)]:[null,null]
    const {rows}=await db.query(`SELECT * FROM (
        SELECT u.id,u.username,u.display_name,u.avatar_version,u.headline,
          EXISTS(SELECT 1 FROM follows WHERE follower_id=$1 AND following_id=u.id) AS followed_by_me,
          CASE WHEN u.username=lower($2) THEN 0 WHEN strpos(u.username,lower($2))=1 OR strpos(${fold("coalesce(u.display_name,'')")},${fold('$2::text')})=1 THEN 1 ELSE 2 END AS rank
        FROM users u WHERE u.suspended_at IS NULL AND u.delete_after IS NULL AND NOT u.needs_username AND ${unblocked('u.id','$1')}
          AND (strpos(u.username,lower($2))>0 OR strpos(${fold("coalesce(u.display_name,'')")},${fold('$2::text')})>0)
      ) found WHERE $3::int IS NULL OR (rank,username)>($3,$4::varchar)
      ORDER BY rank,username LIMIT 21`,[res.locals.uid??null,q,rank,after])
    const last=rows[19]
    res.json({people:rows.slice(0,20).map(({rank,...p})=>p),next_cursor:rows.length>20?last.rank+':'+last.username:null})
  })
}
