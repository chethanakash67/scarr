import type {Express,RequestHandler} from 'express'
import {z} from 'zod'
import {byline,storyShown,veiled} from './anonymous.js'
import {db,fold,unblocked} from './db.js'
import {answered} from './comments.js'

const uuid=z.uuid()
const cursor=z.tuple([z.iso.datetime(),uuid])
const search=z.string().trim().max(100).refine(s=>!s.includes('\0')).default('')

export function writing(app:Express,signedIn:RequestHandler,limit:(n:number)=>RequestHandler){
  const bookmark:RequestHandler=async(req,res)=>{
    const args=[res.locals.uid,uuid.parse(req.params.id)]
    if(req.method==='POST'){
      const result=await db.query(`WITH target AS (SELECT id FROM posts p WHERE id=$2 AND deleted_at IS NULL AND ${storyShown('p','$1')} FOR SHARE),
        added AS (INSERT INTO bookmarks(user_id,post_id) SELECT $1,id FROM target ON CONFLICT DO NOTHING)
        SELECT id FROM target`,args)
      if(!result.rowCount){res.status(404).json({error:'This post is unavailable.'});return}
    }else await db.query('DELETE FROM bookmarks WHERE user_id=$1 AND post_id=$2',args)
    res.sendStatus(204)
  }
  const saveLimit=limit(120)
  app.post('/posts/:id/bookmark',signedIn,saveLimit,bookmark)
  app.delete('/posts/:id/bookmark',signedIn,saveLimit,bookmark)

  const pin:RequestHandler=async(req,res)=>{
    const args=[res.locals.uid,uuid.parse(req.params.id)]
    const client=await db.connect()
    try{
      await client.query('BEGIN')
      // Serialise a writer's pin requests so concurrent tabs cannot exceed the limit.
      await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[args[0]])
      const post=await client.query('SELECT pinned_at FROM posts WHERE user_id=$1 AND id=$2 AND deleted_at IS NULL AND NOT is_anonymous FOR UPDATE',args)
      if(!post.rowCount){await client.query('ROLLBACK');res.status(404).json({error:'Choose one of your published posts.'});return}
      if(req.method==='POST' && !post.rows[0].pinned_at){
        const occupied=await client.query('SELECT id FROM posts WHERE user_id=$1 AND pinned_at IS NOT NULL AND deleted_at IS NULL LIMIT 3',[args[0]])
        if(occupied.rowCount===3){await client.query('ROLLBACK');res.status(409).json({error:'You can pin three posts. Unpin one to make room.'});return}
      }
      await client.query('UPDATE posts SET pinned_at=CASE WHEN $3 THEN coalesce(pinned_at,now()) ELSE NULL END WHERE user_id=$1 AND id=$2',[...args,req.method==='POST'])
      await client.query('COMMIT')
      res.sendStatus(204)
    }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
  }
  const pinLimit=limit(45)
  app.post('/posts/:id/pin',signedIn,pinLimit,pin)
  app.delete('/posts/:id/pin',signedIn,pinLimit,pin)

  app.get('/accounts/:id/replies',async(req,res)=>{
    const owner=uuid.parse(req.params.id)
    const q=search.parse(req.query.q)
    let after
    if(req.query.cursor){
      const raw=z.string().max(200).parse(req.query.cursor)
      let data:unknown
      try{data=JSON.parse(Buffer.from(raw,'base64url').toString())}catch{data=null}
      after=cursor.parse(data)
    }
    // The name is the post's author. A reply also names whom it answers, while that comment is visible.
    const {rows}=await db.query(`SELECT c.id,c.body,c.created_at,c.post_id,left(p.body,180) AS excerpt,
        ${byline('p.is_anonymous',['username','display_name'])},p.is_anonymous,${veiled('c')} AS by_author,c.reply_to IS NOT NULL AS is_reply,${answered('$2')}
      FROM comments c JOIN users m ON c.user_id=m.id JOIN posts p ON c.post_id=p.id JOIN users u ON u.id=p.user_id
      -- What they wrote as the author of an anonymous story is listed for themselves only.
      WHERE m.id=$1 AND (m.id=$2 OR (m.show_replies AND NOT ${veiled('c')})) AND c.deleted_at IS NULL AND p.deleted_at IS NULL
        AND ${unblocked('m.id','$2')} AND ${storyShown('p','$2')}
        AND ($3::timestamptz IS NULL OR (c.created_at,c.id)<($3,$4::uuid))
        AND ($5='' OR strpos(${fold('c.body')},${fold('$5::text')})>0)
      ORDER BY c.created_at DESC,c.id DESC LIMIT 9`,[owner,res.locals.uid??null,after?.[0]??null,after?.[1]??null,q])
    res.json({replies:rows.slice(0,8),next_cursor:rows.length>8?Buffer.from(JSON.stringify([rows[7].created_at,rows[7].id])).toString('base64url'):null})
  })

  app.get('/me/insights',signedIn,async(_req,res)=>{
    const {rows:[data]}=await db.query(`WITH visible AS (
      SELECT id,created_at,(created_at AT TIME ZONE 'UTC')::date AS day,body
      FROM posts WHERE user_id=$1 AND deleted_at IS NULL
    ), days AS (
      SELECT (now() AT TIME ZONE 'UTC')::date - n AS day FROM generate_series(0,27) n
    ), history AS (
      SELECT d.day,count(v.id)::int AS total FROM days d LEFT JOIN visible v USING(day) GROUP BY d.day
    ) SELECT
      (SELECT count(*)::int FROM visible) AS posts,
      (SELECT count(*)::int FROM likes l JOIN visible v ON l.post_id=v.id) AS likes,
      (SELECT count(*)::int FROM comments c JOIN visible v ON c.post_id=v.id WHERE c.deleted_at IS NULL) AS comments,
      (SELECT coalesce(sum(cardinality(regexp_split_to_array(trim(body),'[[:space:]]+'))),0)::int FROM visible) AS words,
      (SELECT json_agg(json_build_object('date',day,'count',total) ORDER BY day) FROM history) AS daily`,[res.locals.uid])
    res.json(data)
  })
}
