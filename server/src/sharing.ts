import type {Express,RequestHandler} from 'express'
import {z} from 'zod'
import {db} from './db.js'

/** The wording writers agree to now. Raise it when the text beside the checkbox changes its meaning. */
export const shareTerms=1
export const shared=(p:string)=>`(${p}.share_at IS NOT NULL AND ${p}.share_ended_at IS NULL)`
const place=z.tuple([z.iso.datetime(),z.uuid()])
const size=20

/** Stories their writers let Scarr show elsewhere. Only the writer and administrators ever learn this. */
export function sharing(app:Express,{signedIn,adminOnly,limit}:{signedIn:RequestHandler,adminOnly:RequestHandler,limit:(n:number)=>RequestHandler}){
  const change:RequestHandler=async(req,res)=>{
    const allow=req.method==='POST'
    // Allowing it again after stopping is a new permission with its own date.
    const {rowCount}=await db.query(`UPDATE posts p SET ${allow?
      `share_at=CASE WHEN ${shared('p')} THEN share_at ELSE now() END,share_terms=CASE WHEN ${shared('p')} THEN share_terms ELSE ${shareTerms} END,share_ended_at=NULL`:
      `share_ended_at=CASE WHEN share_at IS NOT NULL THEN coalesce(share_ended_at,now()) END`}
      WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL`,[z.uuid().parse(req.params.id),res.locals.uid])
    if(!rowCount){res.status(404).json({error:'nothing here'});return}
    res.json({allows_sharing:allow})
  }
  const often=limit(60)
  app.post('/posts/:id/sharing',signedIn,often,change)
  app.delete('/posts/:id/sharing',signedIn,often,change)

  app.get('/admin/shareable',signedIn,adminOnly,async(req,res)=>{
    const {state}=z.object({state:z.enum(['allowed','stopped']).default('allowed')}).parse(req.query)
    let after:[string,string]|undefined
    if(req.query.cursor!==undefined){
      let data:unknown
      try{data=JSON.parse(Buffer.from(z.string().max(200).parse(req.query.cursor),'base64url').toString())}catch{data=null}
      after=place.parse(data)
    }
    const time=state==='allowed'?'p.share_at':'p.share_ended_at'
    // The credit is made here, so an anonymous story can never be passed on with a name.
    const {rows}=await db.query(`SELECT p.id,p.body,p.created_at,p.share_at,p.share_ended_at,${time} AS at,p.tags,p.experience_type,p.is_anonymous,
        CASE WHEN p.is_anonymous THEN 'Anonymous' WHEN u.display_name IS NULL THEN '@'||u.username ELSE u.display_name||' (@'||u.username||')' END AS credit
      FROM posts p JOIN users u ON u.id=p.user_id
      WHERE p.deleted_at IS NULL AND u.suspended_at IS NULL AND ${state==='allowed'?shared('p'):'p.share_ended_at IS NOT NULL'}
        AND ($1::timestamptz IS NULL OR (${time},p.id)<($1,$2::uuid))
      ORDER BY ${time} DESC,p.id DESC LIMIT ${size+1}`,[after?.[0]??null,after?.[1]??null])
    const last=rows[size-1]
    res.json({stories:rows.slice(0,size).map(({at,...s})=>s),
      next_cursor:rows.length>size?Buffer.from(JSON.stringify([last.at,last.id])).toString('base64url'):null})
  })
}
