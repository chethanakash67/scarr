import express,{type Express,type RequestHandler} from 'express'
import {z} from 'zod'
import {createHash} from 'node:crypto'
import {db} from './db.js'

// One draft per member. The website merges versions from several tabs and devices by itself, so
// this only has to refuse a save that started from an older version.
const time=z.number().nonnegative()
const clock=z.record(z.string().max(40),z.number().int().nonnegative()).refine(c=>Object.keys(c).length<=400)
const tagged=z.record(z.string().max(40),z.tuple([z.literal([0,1]),time])).refine(c=>Object.keys(c).length<=200)
const pick=z.tuple([z.string().max(40).nullable(),time])
// Pages from before ticks were counted send a third number.
const named=z.tuple([z.string().max(40).nullable(),time,time.optional()])
const picked=z.object({type:pick.optional(),related:pick.optional(),anonymous:named.optional(),sharing:pick.optional()})
const text=z.string().refine(s=>s.isWellFormed() && !s.includes('\0') && [...s].length<=5000,'this draft cannot be saved')
// Unknown fields are dropped. Deleted text and anything else on the page never gets here.
const words={
  // Every tick of "Post anonymously", and the ones undone on this text. Losing one could show a name.
  ticks:clock.optional(),undone:clock.optional(),
  body:text,used_voice:z.boolean(),tags:z.array(z.string().max(40)).max(3).default([]),did:z.string().max(40).optional(),at:time.optional(),
  keystroke_log:z.array(z.tuple([z.number().nonnegative(),z.enum(['c','s','b','d','n','p','f','g'])])).max(20000),
  voice_log:z.array(z.tuple([z.number().nonnegative(),z.number().int().nonnegative()])).max(6000).optional()
}
const content=z.object({...words,did:z.string().min(1).max(40),last:time.default(0),clock,tagged:tagged.default({}),picked:picked.default({}),
  others:z.array(z.object({...words,type:z.string().max(40).nullish(),related:z.string().max(40).nullish(),
    anonymous:z.string().max(40).nullish(),sharing:z.string().max(40).nullish()})).max(12).default([])})
export const seen=clock
export const ending=z.object({id:z.string().max(40),did:z.string().max(40),clock,tagged:tagged.default({}),picked:picked.default({}),ticks:clock.optional(),at:time,all:z.boolean().optional(),
  // Which versions were left over when another one was published. Not their words.
  aside:z.array(z.string().max(40)).max(12).optional()})
type Ending=z.infer<typeof ending>
type Content=z.infer<typeof content>
// Sent along with every draft. Older ones are looked up for the drafts a page asks about.
const kept=20
/** Whether a draft holds nothing that was not there when it was published or discarded. If a version was
 * left over, this may be it. Then the pages decide, which can compare the texts. */
const covers=(end:Ending,d:Content)=>(end.all || (!d.others.length && !end.aside?.length))
  && Object.entries(d.clock).every(([tab,n])=>(end.clock[tab]??0)>=n)
  && Object.entries(d.tagged).every(([tag,[,at]])=>(end.tagged[tag]?.[1]??-1)>=at)
  // Before anything is typed, the choices are all there is, and only the end of that very draft ends them.
  && (Object.keys(d.clock).length>0 || end.did===d.did)
  && (Object.keys(d.clock).length?['type','related'] as const:['type','related','anonymous','sharing'] as const).every(key=>(end.picked[key]?.[1]??-1)>=(d.picked[key]?.[1]??-1))
const about=async(uid:string,dids:string[],c:Pick<typeof db,'query'>=db):Promise<Ending[]>=>dids.length?
  (await c.query(`SELECT note FROM ended_drafts WHERE user_id=$1 AND did=ANY($2::text[]) ORDER BY mark='ticks' DESC,ended_at DESC LIMIT 100`,[uid,dids])).rows.map(r=>r.note):[]

/** Notes that a draft was published or discarded, and removes the saved copy if it holds nothing newer. */
export async function endDraft(uid:string,end:Ending){
  const {at,...rest}=end
  const mark=createHash('md5').update(JSON.stringify(rest)).digest('hex')
  // Noted before the draft is touched, so a save arriving in between is either refused or removed here.
  await db.query('INSERT INTO ended_drafts(user_id,did,mark,note) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[uid,end.did,mark,JSON.stringify(end)])
  const {rows:[row]}=await db.query(`INSERT INTO drafts(user_id,ended) VALUES($1,jsonb_build_array($2::jsonb))
    ON CONFLICT(user_id) DO UPDATE SET revision=drafts.revision+1,updated_at=now(),
      ended=(SELECT coalesce(jsonb_agg(e ORDER BY n),'[]') FROM (SELECT e,n FROM jsonb_array_elements(drafts.ended||jsonb_build_array($2::jsonb)) WITH ORDINALITY AS x(e,n)
        ORDER BY n DESC LIMIT ${kept}) newest)
    RETURNING revision,content`,[uid,JSON.stringify(end)])
  if(row.content && covers(end,row.content))await db.query('UPDATE drafts SET content=NULL WHERE user_id=$1 AND revision=$2',[uid,row.revision])
}

/** Whether the saved draft holds a tick for this story that the page publishing it has not taken back.
 * It counts even if it was taken back on another version, because this page shows an older one. */
export async function tickedElsewhere(uid:string,did:string,undone:Record<string,number>,c:Pick<typeof db,'query'>){
  const {rows:[row]}=await c.query('SELECT content FROM drafts WHERE user_id=$1',[uid]),d=row?.content as Content|null|undefined
  // It may also be waiting among the versions set aside, or have been told when another version ended.
  const known=[...d?[d,...d.others].filter(v=>v.did===did):[],...await about(uid,[did],c)]
  return known.some(v=>Object.entries(v.ticks??{}).some(([who,n])=>n>(undone[who]??0)))
}

export function drafts(app:Express,signedIn:RequestHandler,limit:(n:number)=>RequestHandler){
  const load=async(uid:string,dids:string[]=[])=>{
    const {rows:[row]}=await db.query('SELECT revision,content AS draft,ended,updated_at FROM drafts WHERE user_id=$1',[uid])
    if(!row)return {revision:0,draft:null,ended:await about(uid,dids),updated_at:null}
    const same=(a:Ending,b:Ending)=>a.id===b.id && a.did===b.did && a.at===b.at
    const held=row.draft?[row.draft.did,...row.draft.others.map((v:{did?:string})=>v.did)].filter(Boolean):[]
    const older=(await about(uid,[...new Set([...dids,...held])])).filter(e=>!row.ended.some((x:Ending)=>same(x,e)))
    return {...row,ended:[...older,...row.ended]}
  }
  app.get('/me/draft',signedIn,async(req,res)=>{
    // The page names the drafts it still holds, which may have ended long ago on another device.
    const dids=z.array(z.string().max(40)).max(20).parse([req.query.did??[]].flat())
    res.json(await load(res.locals.uid,dids))
  })
  app.put('/me/draft',signedIn,limit(1500),express.json({limit:'3mb'}),async(req,res)=>{
    const {base,draft}=z.object({base:z.number().int().nonnegative(),draft:content.nullable()}).parse(req.body)
    const dids=draft?[draft.did,...draft.others.map(v=>v.did??'')].filter(Boolean):[]
    if(draft && (await about(res.locals.uid,[draft.did])).some(end=>covers(end,draft))){
      res.status(409).json({code:'draft_changed',error:'This draft was published or discarded somewhere else.',latest:await load(res.locals.uid,dids)});return
    }
    const {rows:[saved]}=await db.query(`INSERT INTO drafts(user_id,content) SELECT $1,$2::jsonb WHERE $3=0
      ON CONFLICT(user_id) DO NOTHING RETURNING revision,updated_at`,[res.locals.uid,draft && JSON.stringify(draft),base])
    const row=saved??(base?(await db.query(`UPDATE drafts SET content=$2::jsonb,revision=revision+1,updated_at=now()
      WHERE user_id=$1 AND revision=$3 RETURNING revision,updated_at`,[res.locals.uid,draft && JSON.stringify(draft),base])).rows[0]:undefined)
    if(!row){res.status(409).json({code:'draft_changed',error:'This draft was changed somewhere else.',latest:await load(res.locals.uid,dids)});return}
    res.json(row)
  })
  // Every tick of "Post anonymously", by story. They are kept after the texts are gone, because another
  // device may still hold newer words of the same story.
  app.post('/me/draft/ticks',signedIn,limit(600),express.json({limit:'1mb'}),async(req,res)=>{
    const {stories}=z.object({stories:z.record(z.string().min(1).max(40),clock).refine(s=>Object.keys(s).length<=60)}).parse(req.body)
    const all=Object.entries(stories).filter(([,t])=>Object.keys(t).length).sort(([a],[b])=>a<b?-1:1)
    if(all.length)await db.query(`INSERT INTO ended_drafts(user_id,did,mark,note)
      SELECT $1,did,'ticks',jsonb_build_object('id','ticks','did',did,'clock','{}'::jsonb,'tagged','{}'::jsonb,'picked','{}'::jsonb,'at',0,'ticks',ticks::jsonb)
      FROM unnest($2::text[],$3::text[]) x(did,ticks)
      ON CONFLICT(user_id,did,mark) DO UPDATE SET ended_at=now(),note=jsonb_set(ended_drafts.note,'{ticks}',
        (SELECT jsonb_object_agg(tab,n) FROM (SELECT key tab,max(value::numeric) n FROM
          (SELECT * FROM jsonb_each_text(ended_drafts.note->'ticks') UNION ALL SELECT * FROM jsonb_each_text(excluded.note->'ticks')) b GROUP BY key) c))`,
      [res.locals.uid,all.map(([did])=>did),all.map(([,t])=>JSON.stringify(t))])
    res.sendStatus(204)
  })
  app.post('/me/draft/discard',signedIn,limit(120),express.json({limit:'60kb'}),async(req,res)=>{
    await endDraft(res.locals.uid,{...ending.parse(req.body),all:true})
    res.sendStatus(204)
  })
}
