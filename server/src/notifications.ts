import express,{type Express,type RequestHandler} from 'express'
import {z} from 'zod'
import {staying,storyShown,commentShown,veiled} from './anonymous.js'
import {db,unblocked} from './db.js'

const cursor=z.tuple([z.iso.datetime(),z.string().max(60)])
// Likes are grouped by post so a popular story does not bury everything else.
const items=`WITH me AS (SELECT notifications_seen_at AS seen,notify_likes,notify_comments,notify_follows,notify_been FROM users WHERE id=$1),
  items AS (
    SELECT 'like:'||l.post_id AS key,'like' AS kind,max(l.created_at) AS at,count(*)::int AS total,
      (array_agg(l.user_id ORDER BY l.created_at DESC,l.user_id))[1] AS actor,l.post_id,NULL::uuid AS comment_id
    FROM likes l JOIN posts p ON p.id=l.post_id
    WHERE p.user_id=$1 AND p.deleted_at IS NULL AND l.user_id<>$1 AND (SELECT notify_likes FROM me) AND ${unblocked('l.user_id','$1')} AND ${staying('l.user_id')}
    GROUP BY l.post_id
    UNION ALL
    -- Nobody learns who has been there, only that someone has.
    SELECT 'been:'||b.post_id,'been',max(b.created_at),count(*)::int,NULL,b.post_id,NULL
    FROM been_there b JOIN posts p ON p.id=b.post_id
    WHERE p.user_id=$1 AND p.deleted_at IS NULL AND (SELECT notify_been FROM me) AND ${unblocked('b.user_id','$1')}
    GROUP BY b.post_id
    UNION ALL
    -- Publishing a connected story is public, so this one names its writer unless it is anonymous.
    SELECT 'related:'||r.id,'related',r.created_at,1,CASE WHEN NOT r.is_anonymous THEN r.user_id END,r.id,NULL
    FROM posts r JOIN posts p ON p.id=r.related_to
    WHERE p.user_id=$1 AND p.deleted_at IS NULL AND r.deleted_at IS NULL AND r.user_id<>$1 AND (SELECT notify_been FROM me) AND ${storyShown('r','$1')}
    UNION ALL
    SELECT 'comment:'||c.id,'comment',c.created_at,1,c.user_id,c.post_id,c.id
    FROM comments c JOIN posts p ON p.id=c.post_id
    WHERE p.user_id=$1 AND p.deleted_at IS NULL AND c.deleted_at IS NULL AND c.user_id<>$1
      AND (SELECT notify_comments FROM me) AND ${unblocked('c.user_id','$1')}
      -- An answer to my own comment is listed once, as a reply.
      AND NOT EXISTS(SELECT 1 FROM comments mine WHERE mine.id=c.reply_to AND mine.user_id=$1 AND mine.deleted_at IS NULL)
    UNION ALL
    -- Nobody is named when the writer of an anonymous story answers on it.
    SELECT 'reply:'||c.id,'reply',c.created_at,1,CASE WHEN NOT ${veiled('c')} THEN c.user_id END,c.post_id,c.id
    FROM comments c JOIN comments mine ON mine.id=c.reply_to JOIN posts p ON p.id=c.post_id
    WHERE mine.user_id=$1 AND mine.deleted_at IS NULL AND p.deleted_at IS NULL AND c.deleted_at IS NULL AND c.user_id<>$1
      AND (SELECT notify_comments FROM me) AND ${commentShown('c','$1')} AND ${storyShown('p','$1')}
    UNION ALL
    SELECT 'follow:'||f.follower_id,'follow',f.created_at,1,f.follower_id,NULL,NULL
    FROM follows f WHERE f.following_id=$1 AND (SELECT notify_follows FROM me) AND ${unblocked('f.follower_id','$1')} AND ${staying('f.follower_id')}
  )`

export function notifications(app:Express,signedIn:RequestHandler){
  app.get('/me/notifications',signedIn,async(req,res)=>{
    let after
    if(req.query.cursor!==undefined){
      const raw=z.string().max(200).parse(req.query.cursor)
      let data:unknown
      try{data=JSON.parse(Buffer.from(raw,'base64url').toString())}catch{data=null}
      after=cursor.parse(data)
    }
    // Take the time first. Anything newer than the list stays unread.
    const {rows:[{now}]}=await db.query('SELECT now()::timestamptz(3) AS now')
    const {rows}=await db.query(`${items}
      SELECT i.key,i.kind,i.at,i.total,i.post_id,i.comment_id,i.at>(SELECT seen FROM me) AS unread,
        u.id AS user_id,u.username,u.display_name,u.avatar_version,left(p.body,140) AS excerpt,left(c.body,200) AS comment
      FROM items i LEFT JOIN users u ON u.id=i.actor LEFT JOIN posts p ON p.id=i.post_id LEFT JOIN comments c ON c.id=i.comment_id
      WHERE $2::timestamptz IS NULL OR (i.at,i.key)<($2,$3::text)
      ORDER BY i.at DESC,i.key DESC LIMIT 21`,[res.locals.uid,after?.[0]??null,after?.[1]??null])
    const last=rows[19]
    res.json({items:rows.slice(0,20),as_of:now,
      next_cursor:rows.length>20?Buffer.from(JSON.stringify([last.at,last.key])).toString('base64url'):null})
  })
  app.get('/me/notifications/unread',signedIn,async(_req,res)=>{
    const {rows:[count]}=await db.query(`${items} SELECT count(*)::int AS unread FROM items WHERE at>(SELECT seen FROM me)`,[res.locals.uid])
    res.json(count)
  })
  // The client sends back as_of. Never move backwards or into the future.
  app.post('/me/notifications/seen',signedIn,express.json({limit:'1kb'}),async(req,res)=>{
    const {as_of}=z.object({as_of:z.iso.datetime()}).parse(req.body)
    await db.query('UPDATE users SET notifications_seen_at=greatest(notifications_seen_at,least($2::timestamptz,now())) WHERE id=$1',[res.locals.uid,as_of])
    res.sendStatus(204)
  })
}
