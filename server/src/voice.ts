import {between,total,variation} from './scoring.ts'

/** Milliseconds since the previous words were heard, and how many new words arrived. */
export type Heard=[number,number]

// Chrome delivers words in bursts, so shorter gaps say nothing about the speaker.
export const thinking=900
const single=new Set(['um','umm','uh','uhh','uhm','hmm','hmmm','mmm','er','erm','ah','aah','oh','yeah','yep','yup','okay','ok',
  'basically','actually','literally','anyway','anyways','matlab','accha','achha','arre','haan','yaar',
  'मतलब','अच्छा','अरे','हाँ','हां','यार','అంటే','అవును','సరే','అదే','அப்படியே','ஆமா','சரி','ಅಂದ್ರೆ','ಹೌದು','ಸರಿ'])
const pairs=new Set(['you know','i mean','kind of','sort of','i guess','you see'])
// Correct in ordinary sentences.
const allowed=new Set(['that','had','very','really','so','long','far','many','bye','no'])

/** Filler words, and words or pairs said twice in a row. */
export function hesitations(text:string){
  const words=text.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}'’]+/gu)??[]
  let total=0
  for(let i=0;i<words.length;i++){
    const word=words[i],pair=word+' '+words[i+1]
    if(single.has(word))total++
    else if(i && word===words[i-1] && !allowed.has(word) && !/^\p{N}/u.test(word))total++
    if(pairs.has(pair))total++
    else if(i>1 && word===words[i-2] && words[i+1]===words[i-1] && word!==words[i-1])total++
  }
  return total
}

export type Speaking={pauses:number,rhythm:number,pace:number,fillers:number}
/** Fewer recorded words than this say too little about how something was spoken. */
export const enoughWords=12

/** Scores a spoken draft from its pauses and pace. Fillers can only add: speaking fluently costs nothing. */
export function scoreVoice(log:readonly Heard[],body:string):{score:number,breakdown:Speaking}|null{
  let words=0,pauses=0,active=0
  const beats:number[]=[]
  for(const [gap,count] of log){
    words+=count
    if(gap>=thinking)pauses++
    if(!gap || !count)continue
    active+=Math.min(gap,2000)
    beats.push(Math.min(gap,5000)/count)
  }
  if(words<enoughWords || beats.length<3)return null
  // Very short dictations should not earn everything from one pause.
  const hundreds=Math.max(words,40)/100
  const spoken=log.filter(([gap])=>gap).reduce((sum,[,count])=>sum+count,0)
  const wpm=active?spoken*60000/active:0
  const parts={
    pauses:between(pauses/hundreds/4),
    rhythm:between((variation(beats)-.2)/.4),
    // Slow speech is fine. Only a pace beyond speech is not.
    pace:between((330-wpm)/60),
    fillers:between(hesitations(body)/hundreds/2)
  }
  return {score:total(.5*parts.pauses+.35*parts.rhythm+.15*parts.pace,parts.fillers,0),breakdown:parts}
}
