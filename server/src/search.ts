import type {Express,RequestHandler} from 'express'
import {z} from 'zod'
import {byline,storyShown} from './anonymous.js'
import {db,fold} from './db.js'
import {kinds} from './kinds.js'
import {tagKeys,tagsMatching} from './tags.js'

const size=10
const text=fold('p.body')
const query=z.object({
  q:z.string().trim().min(1,'type something to search for').max(100).refine(s=>s.isWellFormed() && !s.includes('\0'),'that search has characters that cannot be used'),
  type:z.enum(kinds).optional(),tag:z.enum(tagKeys).optional(),cursor:z.string().max(300).optional()
})
const place=z.tuple([z.number().int().nonnegative(),z.iso.datetime(),z.uuid()])
/** Percent, underscore and backslash mean themselves here. */
const literal=(s:string)=>s.replace(/[\\%_]/g,'\\$&')

/** A trigram index finds words inside stories without reading them all. Search still works without
 * it, so a database that does not offer it only gets slower. */
export async function prepareSearch(){
  try{
    await db.query('CREATE EXTENSION IF NOT EXISTS pg_trgm')
    await db.query(`CREATE INDEX IF NOT EXISTS posts_words ON posts USING gin((${fold('body')}) gin_trgm_ops) WHERE deleted_at IS NULL`)
  }catch(e){console.warn('story search runs without its index:',(e as Error).message)}
}

export function search(app:Express,limit:(n:number)=>RequestHandler){
  app.get('/search',limit(300),async(req,res)=>{
    const {q,type,tag,cursor}=query.parse(req.query)
    let after
    if(cursor){
      let data:unknown
      try{data=JSON.parse(Buffer.from(cursor,'base64url').toString())}catch{data=null}
      after=place.parse(data)
    }
    // Every word has to appear, in the story or as the start of one of its tags or its kind.
    // The length of a search already limits how many there can be.
    const words=[...new Set(q.split(/\s+/u).map(w=>w.replace(/^#(?=.)/u,'')))]
    const args:unknown[]=[res.locals.uid??null,type??null,tag??null,'%'+literal(q)+'%',after?.[0]??null,after?.[1]??null,after?.[2]??null]
    const add=(value:unknown)=>'$'+args.push(value)
    const each=words.map(w=>{
      const kind=w.length>2?kinds.filter(k=>k.startsWith(w.toLowerCase())):[]
      return {inText:`${text} LIKE ${fold(add('%'+literal(w)+'%')+'::text')}`,
        asTag:`(p.tags && ${add(tagsMatching(w))}::text[] OR coalesce(p.experience_type=ANY(${add(kind)}::text[]),false))`}
    })
    // The exact phrase first, then a matching tag, then the words anywhere. Newer stories first within each.
    const rank=`(CASE WHEN ${text} LIKE ${fold('$4::text')} THEN 2 ELSE 0 END + CASE WHEN ${each.map(w=>w.asTag).join(' OR ')} THEN 1 ELSE 0 END)`
    const {rows}=await db.query(`WITH found AS (
        SELECT p.id,p.user_id,p.body,p.tags,p.experience_type,p.created_at,p.is_anonymous,${rank} AS rank FROM posts p
        WHERE p.deleted_at IS NULL AND ${each.map(w=>`(${w.inText} OR ${w.asTag})`).join(' AND ')}
          AND ($2::text IS NULL OR p.experience_type=$2) AND ($3::text IS NULL OR p.tags @> ARRAY[$3::text]) AND ${storyShown('p','$1')}
      ) SELECT f.id,f.body,f.tags,f.experience_type,f.created_at,f.is_anonymous,f.rank,${byline('f.is_anonymous')} FROM found f JOIN users u ON u.id=f.user_id
      WHERE $5::int IS NULL OR (rank,f.created_at,f.id)<($5,$6::timestamptz,$7::uuid)
      ORDER BY rank DESC,f.created_at DESC,f.id DESC LIMIT ${size+1}`,args)
    const last=rows[size-1]
    res.json({stories:rows.slice(0,size).map(({rank,body,...s})=>({...s,...around(body,q,words)})),
      next_cursor:rows.length>size?Buffer.from(JSON.stringify([last.rank,last.created_at,last.id])).toString('base64url'):null})
  })
}
/** About two lines of the story, starting shortly before the first match. */
function around(body:string,q:string,words:string[]){
  const flat=body.replace(/\s+/gu,' '),low=flat.toLowerCase()
  const at=[q,...words].map(w=>low.indexOf(w.toLowerCase())).find(i=>i>=0)??0
  let start=at>60?flat.lastIndexOf(' ',at-40)+1:0
  if(/[\uDC00-\uDFFF]/.test(flat[start]??''))start++
  const rest=[...flat.slice(start)]
  return {excerpt:(start?'…':'')+rest.slice(0,220).join('')+(rest.length>220?'…':'')}
}
