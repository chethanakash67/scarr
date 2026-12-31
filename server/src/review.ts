import express,{type Express,type RequestHandler} from 'express'
import {z} from 'zod'
import {db,fold} from './db.js'
import {moderate,why} from './moderation.js'

// Copied text and repeated links are signs of promotion, not proof of it. Nothing here hides
// anything. It lists what a person should look at, and remembers what they found to be fine.
const size=50,recent="interval '180 days'"
/** The words alone, so other spaces, capitals or punctuation do not make a copy look new. */
const bare=(text:string)=>`regexp_replace(${fold(text)},'[\\s!-/:-@\\[-\`{-~]+','','g')`
const host=(url:string)=>`regexp_replace(lower(substring(${url} from '^(?:https?://)?([^/?#:]+)')),'^www\\.','')`
// Many unrelated people link to these, so only the very same address counts as repeated.
const shared="'^(.+\\.)?(instagram|facebook|linkedin|twitter|x|youtube|github|medium|substack|threads|t|wa|google|behance|dribbble|linktr)\\.(com|net|me|ee|be)$'"
const target=(url:string)=>`CASE WHEN ${host(url)} ~ ${shared} THEN regexp_replace(lower(${url}),'^https?://(www\\.)?|[/?#]+$','','g') ELSE ${host(url)} END`

export function review(app:Express,{signedIn,adminOnly}:{signedIn:RequestHandler,adminOnly:RequestHandler}){
  app.get('/admin/review',signedIn,adminOnly,async(_req,res)=>{
    // An anonymous story is only ever compared by its words. That its writer has other stories, or
    // the same link on their profile, is never said.
    const {rows:stories}=await db.query(`WITH live AS MATERIALIZED (
        SELECT p.id,p.body,p.created_at,p.is_anonymous,p.user_id,${bare('p.body')} AS words FROM posts p
        WHERE p.deleted_at IS NULL AND p.created_at>now()-${recent}
      ), links AS MATERIALIZED (
        SELECT DISTINCT l.id,regexp_replace(lower(m[1]),'^www\\.','') AS site FROM live l
          CROSS JOIN LATERAL regexp_matches(l.body,'(?:https?://)?((?:[a-z0-9-]+\\.)+(?:com|in|net|org|shop|store|xyz|info|co|io|ly|me|app|site|online))(?![a-z0-9])','gi') m
      ), found AS (
        SELECT id,'same_words' AS reason,'' AS detail,count(*) OVER (PARTITION BY left(words,160)) AS times FROM live
        UNION ALL SELECT id,'same_words','',count(*) OVER (PARTITION BY right(words,160)) FROM live
        UNION ALL SELECT id,'same_link',site,count(*) OVER (PARTITION BY site) FROM links
      ), listed AS (
        SELECT DISTINCT ON (id) * FROM found WHERE times>=CASE reason WHEN 'same_link' THEN 3 ELSE 2 END ORDER BY id,times DESC,reason
      ) SELECT f.id,'story' AS kind,f.reason,f.detail,f.times::int,l.created_at AS at,left(l.body,300) AS excerpt,CASE WHEN NOT l.is_anonymous THEN u.username END AS username
        FROM listed f JOIN live l USING(id) JOIN users u ON u.id=l.user_id
        WHERE NOT EXISTS(SELECT 1 FROM moderation_log m WHERE m.target_id=f.id AND m.action='review_fine' AND m.previous->>'seen'=md5(l.body))
        ORDER BY l.created_at DESC,f.id DESC LIMIT ${size+1}`)
    const {rows:people}=await db.query(`WITH about AS MATERIALIZED (
        SELECT u.id,u.username,u.created_at,u.about,u.website,u.writer,${bare('u.about')} AS words FROM users u WHERE u.suspended_at IS NULL AND u.delete_after IS NULL AND NOT u.needs_username
      ), links AS (
        SELECT DISTINCT a.id,${target('x.url')} AS site FROM about a CROSS JOIN LATERAL (
          SELECT a.website AS url UNION ALL SELECT l->>'url' FROM jsonb_array_elements(CASE WHEN jsonb_typeof(a.writer->'links')='array' THEN a.writer->'links' ELSE '[]' END) l) x WHERE x.url<>''
      ), found AS (
        SELECT id,'same_about' AS reason,'' AS detail,count(*) OVER (PARTITION BY words) AS times FROM about WHERE length(words)>=40
        UNION ALL SELECT id,'same_link',site,count(*) OVER (PARTITION BY site) FROM links
      ), listed AS (
        SELECT DISTINCT ON (id) * FROM found WHERE times>=CASE reason WHEN 'same_link' THEN 3 ELSE 2 END ORDER BY id,times DESC,reason
      ) SELECT f.id,'account' AS kind,f.reason,f.detail,f.times::int,a.created_at AS at,left(a.about,300) AS excerpt,a.username
        FROM listed f JOIN about a USING(id)
        WHERE NOT EXISTS(SELECT 1 FROM moderation_log m WHERE m.target_id=f.id AND m.action='review_fine' AND m.previous->>'seen'=md5(concat(a.about,a.website,a.writer->'links')))
        ORDER BY a.created_at DESC,f.id DESC LIMIT ${size+1}`)
    res.json({items:[...stories.slice(0,size),...people.slice(0,size)],more:stories.length>size || people.length>size})
  })
  // Fine as it is. It comes back to the list if its words or links change.
  app.post('/admin/review/:kind/:id',signedIn,adminOnly,express.json({limit:'6kb'}),async(req,res)=>{
    const id=z.uuid().parse(req.params.id),story=z.enum(['story','account']).parse(req.params.kind)==='story',{reason}=z.object({reason:why}).parse(req.body)
    const done=await moderate(res,async(c,log)=>{
      const {rows:[x]}=await c.query(story?
        "SELECT CASE WHEN p.is_anonymous THEN 'Anonymous' ELSE u.username END AS name,md5(p.body) AS seen FROM posts p JOIN users u ON u.id=p.user_id WHERE p.id=$1 AND p.deleted_at IS NULL":
        "SELECT username AS name,md5(concat(about,website,writer->'links')) AS seen FROM users WHERE id=$1 AND delete_after IS NULL",[id])
      if(!x)return false
      await log({action:'review_fine',kind:story?'story':'account',id,name:x.name,reason,previous:{seen:x.seen}})
      return true
    })
    if(!done){res.status(404).json({error:'this page is no longer available'});return}
    res.sendStatus(204)
  })
}
