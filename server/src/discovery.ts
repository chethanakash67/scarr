import type {Express} from 'express'
import {z} from 'zod'
import {byline,storyShown} from './anonymous.js'
import {db} from './db.js'
import {fileNumber,lastFile,perFile} from './sitemap-limits.js'
import {tagKeys,topics} from './tags.js'

// What search engines and the public archive are offered. It is decided once, here, and as a guest
// would see it: pages, sitemaps, topics and page descriptions all ask the same question.

/** An active writer with a finished username, as `u`. */
const active=(u:string)=>`(${u}.suspended_at IS NULL AND NOT ${u}.needs_username AND ${u}.delete_after IS NULL)`
/** A story in `p` by the writer in `u`. An anonymous one is judged by itself. If it left together
 * with its writer's other stories, anyone could tell whose it is. */
export const findable=(p:string,u:string)=>`(${p}.deleted_at IS NULL AND (${p}.is_anonymous OR ${active(u)}))`
/** A writer in `u` who has a story with their name on it. */
export const findableWriter=(u:string)=>`(${active(u)} AND EXISTS(SELECT 1 FROM posts w WHERE w.user_id=${u}.id AND w.deleted_at IS NULL AND NOT w.is_anonymous))`

const size=8
const list=z.object({
  page:z.string().regex(/^[1-9]\d{0,5}$/,'invalid page').default('1').transform(Number),
  tag:z.enum(tagKeys).optional(),
  // Stories an editor placed first in a topic. They are only shown while they still belong there.
  first:z.string().max(400).transform(s=>s.split(',')).pipe(z.array(z.uuid()).max(6)).optional()
})
const columns=`p.id,left(p.body,400) AS excerpt,p.tags,p.experience_type,p.is_anonymous,${byline('p.is_anonymous',['username','display_name'])}`

export function discovery(app:Express){
  // Pages are cut the same way for everyone, so an address always means the same stories. What a
  // member has blocked is taken out afterwards, which can leave their page a little shorter.
  app.get('/stories',async(req,res)=>{
    const {page,tag,first=[]}=list.parse(req.query),viewer=res.locals.uid??null
    const belongs=`${findable('p','u')} AND ($2::text IS NULL OR p.tags @> ARRAY[$2::text])`
    const from='FROM posts p JOIN users u ON u.id=p.user_id'
    const {rows}=await db.query(`SELECT * FROM (
        SELECT ${columns},p.created_at,${storyShown('p','$1')} AS shown ${from} WHERE ${belongs} AND p.id<>ALL($3::uuid[])
        ORDER BY p.created_at DESC,p.id DESC LIMIT ${size+1} OFFSET $4
      ) found ORDER BY created_at DESC,id DESC`,[viewer,tag??null,first,(page-1)*size])
    const pinned=page===1 && first.length?(await db.query(
      `SELECT ${columns},${storyShown('p','$1')} AS shown ${from} WHERE ${belongs} AND p.id=ANY($3::uuid[]) ORDER BY array_position($3::uuid[],p.id)`,[viewer,tag??null,first])).rows:[]
    // A page after the last one does not exist. The first one does, even before there are stories.
    if(page>1 && !rows.length){res.status(404).json({error:'nothing here'});return}
    const visible=(found:typeof rows)=>found.filter(s=>s.shown).map(({shown,created_at,...story})=>story)
    res.json({page,first:visible(pinned),stories:visible(rows.slice(0,size)),more:rows.length>size})
  })

  // How much there is to read about each topic. Anonymous stories count as stories, and nothing is
  // said about their writers, not even how many there are.
  app.get('/topics',async(_req,res)=>{
    const {rows}=await db.query(`SELECT topic,count(*)::int AS stories,count(DISTINCT p.user_id) FILTER (WHERE NOT p.is_anonymous)::int AS writers
      FROM posts p JOIN users u ON u.id=p.user_id CROSS JOIN unnest(p.tags) topic
      WHERE ${findable('p','u')} AND topic=ANY($1::text[]) GROUP BY topic`,[Object.keys(topics)])
    res.json({topics:Object.fromEntries(rows.map(({topic,stories,writers})=>[topic,{stories,writers}]))})
  })

  // Addresses for the sitemap files, the same for every visitor. Every story and account has a number
  // of its own that never changes. A file is a range of those numbers, so nothing moves when another
  // story, or a whole account, is deleted. New ones always go to the last file.
  const kept={
    posts:{of:'posts p JOIN users u ON u.id=p.user_id',number:'p.sitemap_number',ok:findable('p','u'),name:'p.id'},
    people:{of:'users u',number:'u.sitemap_number',ok:findableWriter('u'),name:'u.username'}
  }
  const file=(number:string)=>`((${number}-1)/${perFile}+1)`
  /** Every file with something in it. Goes from one to the next, without counting what is between. */
  const files=({of,number,ok}:typeof kept.posts)=>{
    const next=(after:string)=>`(SELECT ${file(number)} FROM ${of} WHERE ${ok} AND ${number}>${after} ORDER BY ${number} LIMIT 1)`
    return `ARRAY(WITH RECURSIVE f(file) AS (SELECT ${next('0')} UNION ALL SELECT ${next('f.file*'+perFile)} FROM f WHERE f.file IS NOT NULL)
      SELECT file::float8 FROM f WHERE file IS NOT NULL ORDER BY 1)`
  }
  const asked=z.object({
    file:z.string().regex(fileNumber,'invalid file').transform(Number).pipe(z.number().max(lastFile,'invalid file')).optional(),
    kind:z.enum(['posts','people','files']).optional()
  })
  app.get('/public-pages',async(req,res)=>{
    const {file,kind}=asked.parse(req.query),n=file??1
    // Without a number: which files there are. One question, so both lists are from the same moment.
    const all=file && kind!=='files'?undefined:(await db.query(`SELECT ${files(kept.posts)} AS posts,${files(kept.people)} AS people`)).rows[0]
    if(kind==='files'){res.json({files:all});return}
    const inside=async(k:'posts'|'people')=>{
      if(kind && kind!==k)return []
      const {of,number,ok,name}=kept[k]
      return (await db.query(`SELECT ${name} AS name FROM ${of} WHERE ${number}>$1 AND ${number}<=$2 AND ${ok} ORDER BY ${name}`,[(n-1)*perFile,n*perFile])).rows.map(row=>row.name)
    }
    res.json({posts:await inside('posts'),people:await inside('people'),files:all})
  })
}
