import type {Pool} from 'pg'
import {scoreTyping,type Stroke} from './scoring.ts'
import {scoreVoice,type Heard} from './voice.ts'

/** Raise this whenever the rule changes. Stories already published keep the score and version they have. */
export const scoreVersion=2

/** The whole score of a post, from 0 to 100. Callers show it out of 5, and only to its writer.
 * Typing and speech are judged apart, then counted by how much of the text each one made.
 * `insufficient` means there was too little to judge. That is not a low score. */
export function scorePost(body:string,log:readonly Stroke[],heard:readonly Heard[]|null){
  const typed=log.filter(([,t])=>t==='c'||t==='s'||t==='n').length/6
  const said=(heard??[]).reduce((sum,[,n])=>sum+n,0)
  const share=said?said/(said+typed):0
  const typing=share<1?scoreTyping(log):null,voice=said?scoreVoice(heard!,body):null
  const breakdown={...typing?.breakdown,...(said?{voice:{...voice?.breakdown,share:Math.round(share*100)/100}}:{})}
  // Judge by what is known, as long as that covers most of the text.
  const known=(typing?1-share:0)+(voice?share:0)
  if(known<.5)return {score:0,breakdown:{...breakdown,insufficient:true}}
  const score=((typing?.score??0)*(1-share)+(voice?.score??0)*share)/known
  return {score:Math.round(score*100)/100,breakdown}
}

/** Fills the list of tags for stories that an older release saved with a single one. */
export const copyTags=(db:Pool)=>db.query("UPDATE posts SET tags=ARRAY[tag::text] WHERE tag IS NOT NULL AND tags='{}'")
