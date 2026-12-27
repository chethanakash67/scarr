import type {Draft} from './typing'

// The browser's speech service returns words without punctuation or timings. Scarr
// measures the silence between words as they arrive and punctuates from that.
const comma=850,sentence=1700
const cap=6000
export type Ear={last:number,lead:number,heard:number,pauses:[number,number][],open:boolean}
/** `last` is when words were last heard and `open` whether a spoken sentence is unfinished. */
export const listenFrom=():Ear=>({last:0,lead:0,heard:0,pauses:[],open:false})
const split=(text:string)=>text.trim().split(/\s+/).filter(Boolean)

/** Notes how many words the service has recognised so far in the phrase being spoken. */
export function hear(ear:Ear,d:Draft,text:string,now=Date.now()){
  const words=split(text).length
  if(words<=ear.heard)return
  const gap=ear.last?Math.max(0,now-ear.last):0
  if(!ear.heard)ear.lead=gap
  else if(gap>=comma)ear.pauses.push([ear.heard,gap])
  d.voice_log??=[]
  if(d.voice_log.length<cap)d.voice_log.push([Math.round(gap),Math.min(200,words-ear.heard)])
  ear.heard=words;ear.last=now
}

type Rules={stop:string,joins:RegExp,hangs:RegExp}
const word=(list:string)=>new RegExp('^(?:'+list+')$','iu')
const rules:Record<string,Rules>={
  // joins: words that carry a sentence on. hangs: words nobody ends a clause with.
  en:{stop:'.',joins:word('and|but|or|because|so|which|who|that|then|when|while|if|to|of|for|with|than|though|although|until|since|as|where'),
    hangs:word("a|an|the|and|but|or|so|to|of|in|on|at|for|with|from|by|my|your|his|her|its|our|their|this|that|is|was|are|were|am|be|i|i'm|we|he|she|they|if|because|when|as|very|really|not|have|had|has|will|would|could|should|can|about|into|than|then|who|which|um|uh")},
  hi:{stop:'।',joins:word('और|लेकिन|मगर|क्योंकि|कि|तो|या|जब|फिर|जो'),hangs:word('और|लेकिन|क्योंकि|कि|का|की|के|को|में|से|पर|ने|एक|मेरे|मेरी|मेरा')},
  te:{stop:'.',joins:word('కానీ|మరియు|ఎందుకంటే|అప్పుడు|లేదా|కాబట్టి'),hangs:word('మరియు|కానీ|ఎందుకంటే|ఒక|నా|లేదా|ఈ|ఆ')},
  ta:{stop:'.',joins:word('ஆனால்|மற்றும்|ஏனென்றால்|பிறகு|அல்லது|அதனால்'),hangs:word('மற்றும்|ஆனால்|ஒரு|என்|அல்லது|இந்த|அந்த')},
  kn:{stop:'.',joins:word('ಆದರೆ|ಮತ್ತು|ಏಕೆಂದರೆ|ಆಮೇಲೆ|ಅಥವಾ|ಆದ್ದರಿಂದ'),hangs:word('ಮತ್ತು|ಆದರೆ|ಒಂದು|ನನ್ನ|ಅಥವಾ|ಈ|ಆ')}
}
const rulesFor=(lang:string)=>rules[lang.slice(0,2)]??rules.en
const spelling:Record<string,string>={i:'I',"i'm":'I’m',im:'I’m',"i've":'I’ve',ive:'I’ve',"i'll":'I’ll',"i'd":'I’d',dont:'don’t',doesnt:'doesn’t',didnt:'didn’t',cant:'can’t',
  couldnt:'couldn’t',wouldnt:'wouldn’t',shouldnt:'shouldn’t',isnt:'isn’t',wasnt:'wasn’t',arent:'aren’t',werent:'weren’t',havent:'haven’t',hasnt:'hasn’t',hadnt:'hadn’t',
  thats:'that’s',theres:'there’s',youre:'you’re',theyre:'they’re',alot:'a lot',gonna:'going to',wanna:'want to'}
const ended=/[.!?।…]["'”’)]*\s*$/u,marked=/[.,!?;:।…–—-]["'”’)]*$/u
const question=/^(?:(?:is|are|was|were|do|does|did|can|could|would|should|will|have|has) (?:i|you|he|she|it|we|they|this|that|there)|(?:what|why|how|where|who|when) (?:is|are|was|were|do|does|did|can|could|would|should|will|have|has)) /i
const capital=(s:string)=>s.replace(/^(["'“‘(]*)(\p{Ll})/u,(_,quote,letter)=>quote+letter.toUpperCase())

function finish(text:string,lang:string){
  const body=text.trimEnd()
  if(!body || marked.test(body))return text
  const last=body.split(/[.!?।…\n]+\s*/u).pop()??''
  return body+(lang.startsWith('en') && question.test(last+' ')?'?':rulesFor(lang).stop)
}
/** "comma", "full stop", "question mark" and "new line" can also be spoken in English. */
function spokenMarks(words:string[]){
  const out:{text:string,at:number}[]=[]
  for(let i=0;i<words.length;i++){
    const one=words[i].toLowerCase(),two=one+' '+(words[i+1]??'').toLowerCase()
    const mark=({'full stop':'.','question mark':'?','exclamation mark':'!','new line':'\n','new paragraph':'\n\n'} as Record<string,string>)[two]
    // "a comma" and "the full stop" talk about the mark itself.
    const literal=/^(?:a|an|the|one|every|each|no|this|that|my)$/i.test(words[i-1]??'')
    if((mark || one==='comma') && !literal && (out.length || mark?.startsWith('\n'))){
      if(out.length){
        const last=out[out.length-1]
        last.text=last.text.replace(marked,'')+(mark??',')
      }
      if(mark)i++
    }else out.push({text:words[i],at:i})
  }
  return out
}

/** Adds a finished phrase to the text with capitals and punctuation. False if it does not fit. */
export function write(ear:Ear,d:Draft,phrase:string,lang:string){
  const english=lang.startsWith('en'),{joins,hangs}=rulesFor(lang)
  const raw=split(phrase),consumed=raw.length
  if(!consumed)return true
  // Leave a phrase alone if the service punctuated it.
  const punctuated=raw.some((w,i)=>i<raw.length-1 && /[.,!?।]$/u.test(w)) || /[.!?।]$/u.test(phrase.trim())
  const words=english && !punctuated?spokenMarks(raw):raw.map((text,at)=>({text,at}))
  if(!words.length)return true
  if(english)for(const w of words){
    const [,core,tail]=/^(.*?)([.,!?]*\n*)$/su.exec(w.text)!
    const key=core.toLowerCase().replace('’',"'")
    if(Object.hasOwn(spelling,key))w.text=spelling[key]+tail
  }
  const bare=(text:string)=>text.replace(/[^\p{L}\p{M}\p{N}'’]+$/u,'').replace('’',"'")
  let body=d.body
  const starts=bare(words[0].text)
  if(ear.open && body.trim() && !marked.test(body.trimEnd())){
    const before=bare(split(body).pop()??'')
    if(!hangs.test(before)){
      if(ear.lead>=sentence && !joins.test(starts))body=finish(body,lang)
      else if(ear.lead>=comma)body=body.trimEnd()+','
    }
  }
  let text=''
  words.forEach((w,i)=>{
    const next=words[i+1]
    let out=w.text
    if(i && (/\n$/.test(text) || ended.test(text)))out=capital(out)
    text+=(i && !/\n$/.test(text)?' ':'')+out
    if(punctuated || !next || marked.test(out) || /\n$/.test(out) || hangs.test(bare(out)))return
    const gap=Math.max(0,...ear.pauses.filter(([n])=>n>w.at && n<=next.at).map(([,ms])=>ms))
    if(gap>=sentence && !joins.test(bare(next.text)))text=finish(text,lang)
    else if(gap>=comma)text+=','
  })
  if(!body.trim() || ended.test(body) || /\n\s*$/.test(body))text=capital(text)
  const joined=body+(/\S$/.test(body) && !text.startsWith('\n')?' ':'')+text
  if([...joined].length>5000)return false
  d.body=joined;d.used_voice=true;delete d.run
  ear.open=!marked.test(joined.trimEnd()) && !/\n$/.test(joined)
  // What was heard beyond this phrase belongs to the next one, and so does the silence before it.
  ear.lead=ear.pauses.find(([n])=>n===consumed)?.[1]??0
  ear.heard=Math.max(0,ear.heard-consumed)
  ear.pauses=ear.pauses.filter(([n])=>n>consumed).map(([n,ms])=>[n-consumed,ms])
  return true
}
/** The final text can have fewer words than the guesses before it. Count only what is still unfinished. */
export function align(ear:Ear,pending:string){
  ear.heard=Math.min(ear.heard,split(pending).length)
  ear.pauses=ear.pauses.filter(([n])=>n<ear.heard)
}
/** Ends the last spoken sentence once the microphone stops. */
export function settle(ear:Ear,d:Draft,lang:string){
  if(!ear.open)return
  ear.open=false
  const next=finish(d.body,lang)
  if([...next].length<=5000)d.body=next
}
