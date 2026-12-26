/** Milliseconds since the previous words were heard, and how many new words arrived. */
export type Heard=[number,number]
export type VoiceBreakdown={pauses:number,fillers:number,rhythm:number,pace:number,share:number}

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

/** Scores a spoken draft. Thinking pauses, fillers, uneven rhythm and a natural pace add points. */
export function scoreVoice(log:readonly Heard[],body:string):Omit<VoiceBreakdown,'share'>|null{
  let words=0,pauses=0,active=0
  const beats:number[]=[]
  for(const [gap,count] of log){
    words+=count
    if(gap>=thinking)pauses++
    if(!gap || !count)continue
    active+=Math.min(gap,2000)
    beats.push(Math.min(gap,5000)/count)
  }
  if(!words)return null
  // Very short dictations should not earn everything from one pause.
  const hundreds=Math.max(words,40)/100
  const mean=beats.reduce((a,b)=>a+b,0)/(beats.length||1)
  const cv=mean?Math.sqrt(beats.reduce((a,b)=>a+(b-mean)**2,0)/beats.length)/mean:0
  const spoken=log.filter(([gap])=>gap).reduce((sum,[,count])=>sum+count,0)
  const wpm=active?spoken*60000/active:0
  const pace=!wpm?0:wpm<60?wpm/4:wpm<=210?15:Math.max(0,(270-wpm)/60*15)
  return {
    pauses:Math.min(40,pauses/hundreds/4*40),
    fillers:Math.min(20,hesitations(body)/hundreds/2*20),
    rhythm:Math.max(0,Math.min(25,(cv-.2)/.4*25)),
    pace
  }
}

/** Combines both scores by how much of the text was spoken. */
export function scoreEntry<T extends object>(typing:{score:number,breakdown:T},typed:number,log:readonly Heard[],body:string){
  const voice=scoreVoice(log,body)
  if(!voice)return typing
  const words=log.reduce((sum,[,count])=>sum+count,0)
  const share=words/(words+typed/6)
  const spoken=Object.values(voice).reduce((a,b)=>a+b,0)
  return {score:Math.min(100,Math.max(0,Math.round((typing.score*(1-share)+spoken*share)*100)/100)),
    breakdown:{...typing.breakdown,voice:{...voice,share:Math.round(share*100)/100}}}
}
