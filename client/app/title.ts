// How a story is named in lists, tabs and share previews. Writers give no title, so their own first
// sentence is used, never words they did not write.
const ends=/[.!?।॥؟…]+["'”’»)\]]*(?=\s|$)|[。！？]+[」』”’)]*/gu
const short=/(?:^|[\s("“‘])(?:(?!I\b)\p{Lu}|Mr|Mrs|Ms|Dr|Prof|Rs|St|Sr|Jr|vs|No|e\.g|i\.e|a\.m|p\.m)\.$/u
const length=(text:string)=>[...text].length
export const flat=(text:string)=>text.replace(/\s+/gu,' ').trim()

/** Where the first sentence ends, or the first line if that comes sooner. */
export function openingEnd(text:string){
  const start=text.length-text.trimStart().length,line=text.indexOf('\n',start),last=line<0?text.length:line
  for(const m of text.slice(0,last).matchAll(ends)){
    const end=m.index+m[0].length
    // "Hi." or "Mr." says too little, and a small letter means that the sentence goes on.
    if(length(text.slice(start,end))<12 || short.test(text.slice(0,end)) || /^\s*\p{Ll}/u.test(text.slice(end,last)))continue
    return end
  }
  return last
}
/** How much of the start can stand as the heading of the story. 0 when it is too long, or all there is. */
export function headingEnd(text:string){
  const end=openingEnd(text),size=length(text.slice(0,end).trim())
  return size>2 && size<=120 && text.slice(end).trim()?end:0
}
/** Shortens at a word. Letters with their signs and joined emoji are never cut apart. */
export function trim(text:string,max:number){
  const parts=Array.from(new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(text),s=>s.segment)
  if(parts.length<=max)return text
  const part=parts.slice(0,max).join(''),word=part.replace(/\s+\S*$/u,'')
  // A very long first word, or writing without spaces, is cut where it stands.
  return (word.length>part.length/2?word:part).replace(/[\s,;:–—-]+$/u,'')+'…'
}
export const titleOf=(body:string)=>trim(flat(body.slice(0,openingEnd(body))),70)
/** What comes after the title, so a preview does not say the same thing twice. */
export function summaryOf(body:string){
  const end=openingEnd(body),rest=flat(body.slice(end))
  return trim(length(flat(body.slice(0,end)))<=70 && length(rest)>=60?rest:flat(body),190)
}
/** The language of a story, but only when its letters leave no doubt. Other scripts and letters are
 * shared by several languages, and nothing is guessed from the person who wrote it. */
export function langOf(text:string){
  const letters=text.match(/\p{L}/gu)?.length??0
  for(const [lang,script] of [['te',/\p{Script=Telugu}/gu],['ta',/\p{Script=Tamil}/gu],['kn',/\p{Script=Kannada}/gu]] as const){
    const own=text.match(script)?.filter(c=>/\p{L}/u.test(c)).length??0
    if(own && own>=letters*.9)return lang
  }
}
