import type {Express,RequestHandler,Response} from 'express'
import type {Pool,PoolClient} from 'pg'
import {z} from 'zod'
import {byline,storyShown} from './anonymous.js'
import {db} from './db.js'

const uuid=z.uuid()
const place=z.tuple([z.iso.datetime(),uuid])
const missing=(res:Response)=>res.status(404).json({error:'this page is no longer available'})
const size=5

/** The story another one answers. A removed and a hidden one look the same. */
export const answered=(viewer:string)=>`(SELECT CASE WHEN o.deleted_at IS NOT NULL OR NOT ${storyShown('o',viewer)} THEN json_build_object('unavailable',true)
    WHEN o.is_anonymous THEN json_build_object('id',o.id,'is_anonymous',true,'excerpt',left(o.body,140))
    ELSE json_build_object('id',o.id,'username',a.username,'display_name',a.display_name,'excerpt',left(o.body,140)) END
  FROM posts o JOIN users a ON a.id=o.user_id WHERE o.id=p.related_to) AS related`
export const canAnswer=async(post:string,uid:string,on:Pool|PoolClient=db)=>!!(await on.query(
  `SELECT 1 FROM posts p WHERE id=$1 AND deleted_at IS NULL AND ${storyShown('p','$2')}`,[post,uid])).rowCount

export function connections(app:Express,signedIn:RequestHandler,limit:(n:number)=>RequestHandler){
  // Repeating a request changes nothing, so quick clicks and retries are safe. Only totals are ever returned.
  const been:RequestHandler=async(req,res)=>{
    const args=[uuid.parse(req.params.id),res.locals.uid]
    const add=req.method==='POST'
    const {rows:[target]}=await db.query(`WITH target AS (SELECT id,user_id FROM posts p WHERE id=$1 AND deleted_at IS NULL AND ${storyShown('p','$2')} FOR SHARE),
      changed AS (${add?'INSERT INTO been_there(post_id,user_id) SELECT id,$2 FROM target WHERE user_id<>$2 ON CONFLICT DO NOTHING':
        'DELETE FROM been_there WHERE post_id IN (SELECT id FROM target) AND user_id=$2'} RETURNING post_id) SELECT user_id FROM target`,args)
    if(!target){missing(res);return}
    if(add && target.user_id===res.locals.uid){res.status(400).json({error:'this is your own story'});return}
    const {rows:[state]}=await db.query(`SELECT count(*)::int AS been_count,
      count(*) FILTER (WHERE user_id=$2)>0 AS been_by_me FROM been_there WHERE post_id=$1`,args)
    res.json(state)
  }
  const often=limit(240)
  app.post('/posts/:id/been',signedIn,often,been)
  app.delete('/posts/:id/been',signedIn,often,been)

  app.get('/posts/:id/related',async(req,res)=>{
    const id=uuid.parse(req.params.id),viewer=res.locals.uid??null
    let after:[string,string]|undefined
    if(req.query.cursor!==undefined){
      let data:unknown
      try{data=JSON.parse(Buffer.from(z.string().max(200).parse(req.query.cursor),'base64url').toString())}catch{data=null}
      after=place.parse(data)
    }
    const known=await db.query(`SELECT 1 FROM posts p WHERE id=$1 AND deleted_at IS NULL AND ${storyShown('p','$2')}`,[id,viewer])
    if(!known.rowCount){missing(res);return}
    const visible=`p.related_to=$1 AND p.deleted_at IS NULL AND ${storyShown('p','$2')}`
    const {rows}=await db.query(`SELECT p.id,left(p.body,220) AS excerpt,p.experience_type,p.created_at,${byline('p.is_anonymous')},p.is_anonymous,coalesce(p.user_id=$2,false) AS is_mine,
        (SELECT count(*)::int FROM posts p WHERE ${visible}) AS total
      FROM posts p JOIN users u ON u.id=p.user_id WHERE ${visible} AND ($3::timestamptz IS NULL OR (p.created_at,p.id)<($3,$4::uuid))
      ORDER BY p.created_at DESC,p.id DESC LIMIT ${size+1}`,[id,viewer,after?.[0]??null,after?.[1]??null])
    const last=rows[size-1]
    res.json({total:rows[0]?.total??0,stories:rows.slice(0,size).map(({total,...s})=>s),
      next_cursor:rows.length>size?Buffer.from(JSON.stringify([last.created_at,last.id])).toString('base64url'):null})
  })
}
