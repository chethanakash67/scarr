import express,{type Express,type RequestHandler,type Response} from 'express'
import {z} from 'zod'
import {asMember,db,fold} from './db.js'
import {byline,commentShown,storyShown,veiled} from './anonymous.js'
import {removeContent} from './moderation.js'

const uuid=z.uuid()
const comment=z.object({
  body:z.string().trim().refine(v=>v.isWellFormed() && !v.includes('\0') && v.length>0 && [...v].length<=1000,'write 1 to 1,000 characters'),
  reply_to:uuid.nullable().default(null),
  // One for each comment someone means to post. Pages opened before an update send none.
  submission_id:uuid.optional()
})
const place=z.tuple([z.iso.datetime(),uuid,uuid.optional()])
const missing=(res:Response)=>res.status(404).json({error:'this page is no longer available'})
type Row={id:string,created_at:string}
const encode=(row:Row,first?:string)=>Buffer.from(JSON.stringify(first?[row.created_at,row.id,first]:[row.created_at,row.id])).toString('base64url')
function decode(raw:unknown){
  if(raw===undefined)return [null,null,null] as const
  let value:unknown
  try{value=JSON.parse(Buffer.from(z.string().max(200).parse(raw),'base64url').toString())}catch{value=null}
  // The third part is a conversation that was shown first, out of its turn.
  const [at,id,first=null]=place.parse(value)
  return [at,id,first] as const
}
export const live=(c:string,viewer:string)=>`${c}.deleted_at IS NULL AND ${commentShown(c,viewer)}`
// Whom a reply answers. The name is left out once that comment is deleted or hidden.
export const answered=(viewer:string)=>`(SELECT u.username FROM comments o JOIN users u ON u.id=o.user_id
  WHERE o.id=c.reply_to AND NOT ${veiled('o')} AND ${live('o',viewer)}) AS reply_to_username,
  EXISTS(SELECT 1 FROM comments o WHERE o.id=c.reply_to AND ${veiled('o')} AND o.deleted_at IS NULL) AS reply_to_author`
// Someone commenting on their own anonymous story stays anonymous. by_author marks them.
const who=(viewer:string)=>`${byline(veiled('c'),['id AS user_id','username','display_name'])},${veiled('c')} AS by_author,coalesce(c.user_id=${viewer},false) AS is_mine`
const fields=(viewer:string)=>`c.id,c.body,c.created_at,c.thread_id,c.reply_to,${who(viewer)}`
const preview=3,page=20,around=10

type Part={replies:Record<string,unknown>[],replies_cursor:string|null,earlier_cursor?:string|null}
/** Up to `size` replies for each thread, oldest first, with the total and a cursor for more. */
async function replies(threads:string[],viewer:string|null,size:number,after:readonly (string|null)[]=[null,null]):Promise<Map<string,Part>>{
  const {rows}=await db.query(`SELECT * FROM (
      SELECT ${fields('$2')},${answered('$2')},
        row_number() OVER (PARTITION BY c.thread_id ORDER BY c.created_at,c.id)::int AS n
      FROM comments c JOIN users u ON u.id=c.user_id
      WHERE c.thread_id=ANY($1::uuid[]) AND ${live('c','$2')}
        AND ($4::timestamptz IS NULL OR (c.created_at,c.id)>($4,$5::uuid))
    ) r WHERE n<=$3+1 ORDER BY created_at,id`,[threads,viewer,size,after[0],after[1]])
  return new Map(threads.map(id=>{
    const list=rows.filter(r=>r.thread_id===id).map(({n,...r})=>r)
    return [id,{replies:list.slice(0,size),replies_cursor:list.length>size?encode(list[size-1]):null}]
  }))
}

/** The replies just before a place in a conversation, oldest first, with a cursor for earlier ones. */
async function earlier(thread:string,viewer:string|null,size:number,before:readonly (string|null)[]){
  const {rows}=await db.query(`SELECT ${fields('$2')},${answered('$2')} FROM comments c JOIN users u ON u.id=c.user_id
    WHERE c.thread_id=$1 AND ${live('c','$2')} AND (c.created_at,c.id)<($4,$5::uuid)
    ORDER BY c.created_at DESC,c.id DESC LIMIT $3+1`,[thread,viewer,size,before[0],before[1]])
  const list=rows.slice(0,size).reverse()
  return {replies:list,earlier_cursor:rows.length>size?encode(list[0]):null}
}

export function comments(app:Express,signedIn:RequestHandler,limit:(n:number)=>RequestHandler){
  // A deleted or hidden comment keeps its place while other people's replies remain.
  const roots=(where:string)=>`SELECT c.id,c.created_at,NOT (${live('c','$2')}) AS unavailable,c.body,${who('$2')}
    FROM comments c JOIN users u ON u.id=c.user_id
    WHERE c.post_id=$1 AND c.thread_id IS NULL AND ${where} AND ((${live('c','$2')})
      OR EXISTS(SELECT 1 FROM comments r WHERE r.thread_id=c.id AND ${live('r','$2')}))`
  const conceal=(c:Record<string,unknown>)=>c.unavailable?{id:c.id,created_at:c.created_at,unavailable:true}:c

  app.get('/posts/:id/comments',async(req,res)=>{
    const id=uuid.parse(req.params.id),viewer=res.locals.uid??null
    const after=decode(req.query.cursor)
    const focus=uuid.optional().catch(undefined).parse(req.query.focus)
    const {rows:[post]}=await db.query(`SELECT (SELECT count(*)::int FROM comments c WHERE c.post_id=p.id AND ${live('c','$2')}) AS total
      FROM posts p WHERE id=$1 AND deleted_at IS NULL AND ${storyShown('p','$2')}`,[id,viewer])
    if(!post){missing(res);return}
    // Opened from a link: put that conversation first, with the replies around the one asked for.
    let first:Row|undefined,target:(Row & {live:boolean})|undefined
    if(focus){
      target=(await db.query(`SELECT c.id,c.created_at,c.thread_id,${live('c','$2')} AS live FROM comments c WHERE c.id=$1 AND c.post_id=$3`,[focus,viewer,id])).rows[0]
      const [root]=(await db.query(roots('c.id=(SELECT coalesce(thread_id,id) FROM comments WHERE id=$3 AND post_id=$1)'),[id,viewer,focus])).rows
      first=root
    }
    // It is left out of its usual place, on this page and on all that follow.
    const elsewhere=first?.id??after[2],size=first?9:10
    const {rows}=await db.query(`${roots("($3::timestamptz IS NULL OR (c.created_at,c.id)<($3,$4::uuid)) AND c.id IS DISTINCT FROM $5::uuid")}
      ORDER BY c.created_at DESC,c.id DESC LIMIT $6`,[id,viewer,after[0],after[1],elsewhere,size+1])
    const shown=[...(first?[first]:[]),...rows.slice(0,size)]
    const threads=await replies(shown.map(c=>c.id),viewer,preview)
    if(first && target){
      if(target.id===first.id)threads.set(first.id,(await replies([first.id],viewer,page)).get(first.id)!)
      else{
        const from=[target.created_at,target.id] as const
        const [before,after]=await Promise.all([earlier(first.id,viewer,around,from),replies([first.id],viewer,around,from)])
        const own=target.live?(await db.query(`SELECT ${fields('$2')},${answered('$2')} FROM comments c JOIN users u ON u.id=c.user_id WHERE c.id=$1`,[target.id,viewer])).rows:[]
        const rest=after.get(first.id)!
        threads.set(first.id,{replies:[...before.replies,...own,...rest.replies],replies_cursor:rest.replies_cursor,earlier_cursor:before.earlier_cursor})
      }
    }
    res.json({...(focus?{found:!!target?.live}:{}),comments:shown.map(c=>({...conceal(c),...threads.get(c.id)})),next_cursor:rows.length>size?encode(rows[size-1],elsewhere??undefined):null,total:post.total})
  })
  app.get('/posts/:id/comments/:comment/replies',async(req,res)=>{
    const id=uuid.parse(req.params.id),thread=uuid.parse(req.params.comment),viewer=res.locals.uid??null
    const after=decode(req.query.cursor),before=decode(req.query.before)
    const known=await db.query(`SELECT 1 FROM comments c JOIN posts p ON p.id=c.post_id
      WHERE c.id=$1 AND p.id=$2 AND p.deleted_at IS NULL AND ${storyShown('p','$3')}`,[thread,id,viewer])
    if(!known.rowCount){missing(res);return}
    res.json(before[0]?await earlier(thread,viewer,page,before):(await replies([thread],viewer,page,after)).get(thread))
  })
  app.post('/posts/:id/comments',signedIn,limit(45),express.json({limit:'12kb'}),async(req,res)=>{
    const {body,reply_to,submission_id}=comment.parse(req.body),post=uuid.parse(req.params.id),uid=res.locals.uid
    const saved=await asMember(res,async c=>{
      const add=()=>c.query(`
      WITH visible AS (SELECT id FROM posts p WHERE id=$1 AND deleted_at IS NULL AND ${storyShown('p','$2')} FOR SHARE),
      target AS (SELECT c.id,coalesce(c.thread_id,c.id) AS thread FROM comments c WHERE c.id=$4 AND c.post_id=$1 AND ${live('c','$2')}),
      c AS (INSERT INTO comments(post_id,user_id,body,thread_id,reply_to,submission_id)
        SELECT v.id,$2,$3,t.thread,t.id,$5 FROM visible v LEFT JOIN target t ON true WHERE $4::uuid IS NULL OR t.id IS NOT NULL
        ON CONFLICT(user_id,submission_id) WHERE submission_id IS NOT NULL DO NOTHING
        RETURNING *)
      SELECT ${fields('$2')},${answered('$2')} FROM c JOIN users u ON u.id=c.user_id`,
      [post,uid,body,reply_to,submission_id??null])
      const {rows}=await add()
      if(rows.length || !submission_id)return {made:rows[0]}
      // The first attempt arrived although its answer was lost.
      const {rows:[known]}=await c.query(`SELECT ${fields('$2')},${answered('$2')},c.deleted_at IS NOT NULL AS deleted FROM comments c JOIN users u ON u.id=c.user_id
        WHERE c.user_id=$2 AND c.submission_id=$1 AND c.post_id=$3`,[submission_id,uid,post])
      return {known}
    })
    if(!saved)return
    if(saved.known){
      const {deleted,...known}=saved.known
      if(deleted)res.status(409).json({code:'comment_deleted',error:'this comment was already posted, and it has been deleted since. post again to add a new one.'})
      else if(known.body!==body)res.status(409).json({code:'comment_posted',latest:known,error:'an earlier version of this comment was already posted. delete that one, or post again to add this as well.'})
      else res.json(known)
      return
    }
    if(!saved.made){
      if(reply_to)res.status(404).json({error:'that comment is no longer available'})
      else missing(res)
      return
    }
    res.status(201).json(saved.made)
  })
  app.delete('/posts/:id/comments/:comment',signedIn,express.json({limit:'6kb'}),async(req,res)=>{
    const comment=uuid.parse(req.params.comment),post=uuid.parse(req.params.id)
    const {rowCount}=await db.query(`UPDATE comments c SET deleted_at=now() FROM posts p
      WHERE c.id=$1 AND c.post_id=$2 AND c.user_id=$3 AND c.deleted_at IS NULL
      AND p.id=c.post_id AND p.deleted_at IS NULL`,[comment,post,res.locals.uid])
    if(!rowCount && !(res.locals.isAdmin && await removeContent(res,'comment',comment,req.body,post))){missing(res);return}
    res.sendStatus(204)
  })

  // What other people answered to my comments. Private to me.
  app.get('/me/replies',signedIn,async(req,res)=>{
    const q=z.string().trim().max(100).refine(s=>!s.includes('\0')).default('').parse(req.query.q)
    const after=decode(req.query.cursor)
    const {rows}=await db.query(`SELECT c.id,c.body,c.created_at,c.post_id,left(mine.body,180) AS excerpt,${byline(veiled('c'),['username','display_name'])},${veiled('c')} AS by_author
      FROM comments c JOIN comments mine ON mine.id=c.reply_to JOIN users u ON u.id=c.user_id JOIN posts p ON p.id=c.post_id
      WHERE mine.user_id=$1 AND mine.deleted_at IS NULL AND c.user_id<>$1 AND p.deleted_at IS NULL
        AND ${live('c','$1')} AND ${storyShown('p','$1')}
        AND ($2::timestamptz IS NULL OR (c.created_at,c.id)<($2,$3::uuid))
        AND ($4='' OR strpos(${fold('c.body')},${fold('$4::text')})>0)
      ORDER BY c.created_at DESC,c.id DESC LIMIT 9`,[res.locals.uid,after[0],after[1],q])
    res.json({replies:rows.slice(0,8),next_cursor:rows.length>8?encode(rows[7]):null})
  })
}
