import type {Pool} from 'pg'
import {scoreTyping,type Stroke} from './scoring.js'
import {scoreEntry,type Heard} from './voice.js'

/** The whole score of a post, from 0 to 100. Callers show it out of 5. */
export function scorePost(body:string,log:readonly Stroke[],heard:readonly Heard[]|null){
  const length=[...body].length
  const typed=log.filter(([,t])=>t==='c'||t==='s'||t==='n').length
  // Spoken words leave no characters in the typing log, so estimate them from this text.
  const words=body.split(/\s+/).filter(Boolean).length||1
  const spoken=(heard??[]).reduce((sum,[,n])=>sum+n,0)*length/words
  return scoreEntry(scoreTyping(log,length,spoken),typed,heard??[],body)
}

/** Posts scored by an older rule are scored again from the log saved with them. */
export async function rescore(db:Pool){
  await db.query("UPDATE posts SET tags=ARRAY[tag::text] WHERE tag IS NOT NULL AND tags='{}'")
  let total=0
  for(;;){
    const {rows}=await db.query(`SELECT id,body,keystroke_log,CASE WHEN used_voice THEN voice_log END AS voice_log
      FROM posts WHERE NOT score_breakdown ? 'removed' LIMIT 50`)
    for(const p of rows){
      const {score,breakdown}=scorePost(p.body,p.keystroke_log,p.voice_log)
      // Keep the older parts beside the new ones. A release that still shows them runs until this one is up.
      await db.query('UPDATE posts SET score=$2,score_breakdown=score_breakdown||$3::jsonb WHERE id=$1',[p.id,score,breakdown])
    }
    total+=rows.length
    if(rows.length<50)return total
  }
}
