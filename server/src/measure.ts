import express,{type Express,type RequestHandler} from 'express'
import {z} from 'zod'
import {db} from './db.js'
import {today} from './forget.js'

const on=process.env.SCARR_MEASURE==='on'
const pages=['home','stories','topic','story','writer','guide'] as const
const about={page:z.enum(pages),detail:z.enum(['search','paid','link','direct','unknown']),day:z.iso.date()}
// Everything that can be counted. Whatever else is sent is refused, so no address or name can get in.
const event=z.discriminatedUnion('name',[
  z.strictObject({name:z.literal('view'),page:z.enum(pages)}),
  z.strictObject({name:z.literal('story_read'),page:z.literal('story')}),
  // A visit, and later that the same visit opened a second story. Both say where it came from, on what
  // kind of page and which day it began, so they end up in the same row.
  z.strictObject({name:z.literal('visit'),...about}),
  z.strictObject({name:z.literal('went_on'),...about}),
  z.strictObject({name:z.enum(['LCP','INP','CLS']),page:z.enum(pages),detail:z.enum(['good','needs-improvement','poor'])}),
  // How visits were counted before. Pages opened before an update can still send these.
  z.strictObject({name:z.literal('arrive'),page:z.enum(pages),detail:z.enum(['search','link','direct'])}),
  z.strictObject({name:z.literal('next_story'),page:z.literal('story')})
])
type Event=z.infer<typeof event>
/** Adds up what is the same. In one order, so two requests at once can't wait for each other. */
function totals<E extends Event>(events:E[],keyOf:(e:E)=>string[]){
  const found=new Map<string,{key:string[],count:number}>()
  for(const e of events){
    const key=keyOf(e),row=found.get(key.join())??{key,count:0}
    row.count++;found.set(key.join(),row)
  }
  return [...found.keys()].sort().map(k=>found.get(k)!)
}
const columns=(rows:ReturnType<typeof totals>)=>[...[0,1,2].map(i=>rows.map(r=>r.key[i])),rows.map(r=>r.count)]
// Fewer than this could be one person someone knows.
const few=5
/** What an administrator may see of a group of visits. When nearly nobody or nearly everybody went on,
 * a share would give away the small group that is left over, so neither number is told, nor why. */
export function shareOf({visits,went_on}:{visits:number,went_on:number}){
  const enough=went_on>=few && visits-went_on>=few
  return {visits:visits<few?null:visits,went_on:enough?went_on:null,share:enough?Math.floor(went_on*1000/visits)/10:null}
}
/** Counts what is read, never who reads it. Off unless SCARR_MEASURE=on. */
export function measure(app:Express,{signedIn,adminOnly,limit}:{signedIn:RequestHandler,adminOnly:RequestHandler,limit:(n:number)=>RequestHandler}){
  app.post('/measure',limit(400),express.json({limit:'4kb'}),async(req,res)=>{
    if(!on){res.status(404).json({error:'nothing here'});return}
    const {events}=z.strictObject({events:z.array(event).min(1).max(20)}).parse(req.body)
    const visits=totals(events.filter(e=>e.name==='visit'),e=>[e.day,e.detail,e.page])
    const wentOn=totals(events.filter(e=>e.name==='went_on'),e=>[e.day,e.detail,e.page])
    const counts=totals(events.filter(e=>e.name!=='visit' && e.name!=='went_on'),e=>[e.name,e.page,'detail' in e?e.detail:''])
    // The day comes from the visitor's clock. One that is wrong is left out of both numbers.
    const recent=(day:string)=>`${day} BETWEEN ${today}-1 AND ${today}+1`
    if(visits.length)await db.query(`INSERT INTO reading_visits(day,source,landing,visits) SELECT * FROM unnest($1::date[],$2::text[],$3::text[],$4::int[]) AS v(day,source,landing,visits)
      WHERE ${recent('day')} ON CONFLICT(day,source,landing) DO UPDATE SET visits=reading_visits.visits+EXCLUDED.visits`,columns(visits))
    // A visit goes on once at most, so there are never more of those than visits, whatever is sent.
    for(const {key,count} of wentOn)await db.query(`UPDATE reading_visits SET went_on=least(visits,went_on+$4) WHERE day=$1 AND source=$2 AND landing=$3 AND ${recent('day')}`,[...key,count])
    if(counts.length)await db.query(`INSERT INTO reading_counts(day,name,page,detail,count) SELECT ${today},* FROM unnest($1::text[],$2::text[],$3::text[],$4::int[])
      ON CONFLICT(day,name,page,detail) DO UPDATE SET count=reading_counts.count+EXCLUDED.count`,columns(counts))
    res.sendStatus(204)
  })
  app.get('/admin/reading',signedIn,adminOnly,async(_req,res)=>{
    const [{rows},{rows:visits}]=await Promise.all([
      db.query(`SELECT name,page,detail,sum(count)::int AS count FROM reading_counts WHERE day>${today}-28 GROUP BY name,page,detail ORDER BY name,page,detail`),
      db.query(`SELECT source,landing,sum(visits)::int AS visits,sum(went_on)::int AS went_on FROM reading_visits WHERE day>${today}-28 GROUP BY source,landing ORDER BY source,landing`)])
    const shown=rows.map(r=>({...r,count:r.count<few?null:r.count})),before=(r:{name:string})=>r.name==='arrive' || r.name==='next_story'
    // No sums over several sources. Next to the separate numbers they would tell the hidden ones.
    const search=visits.find(v=>v.source==='search' && v.landing==='story')??{visits:0,went_on:0}
    res.json({on,counts:shown.filter(r=>!before(r)),search:shareOf(search),
      visits:visits.map(v=>({source:v.source,landing:v.landing,...shareOf(v)})),
      // Counted separately, so nobody can say which of these visits went on. No share is made up for them.
      before:shown.filter(before)})
  })
}
