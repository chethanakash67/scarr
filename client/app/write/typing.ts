type Kind='c'|'s'|'b'|'d'|'n'|'p'|'f'|'g'
export type Draft={body:string,keystroke_log:[number,Kind][],used_voice:boolean,last:number,had_voice?:boolean,tag?:string}
export const empty=():Draft=>({body:'',used_voice:false,keystroke_log:[],last:0})
export const blocked=/^(insertFromPaste|insertFromDrop|insertReplacementText|insertFromYank)/
export const pasteShortcut=(e:{key:string,ctrlKey:boolean,metaKey:boolean,shiftKey:boolean})=>
  ((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==='v') || (e.shiftKey && e.key==='Insert')

// No key, swipe, suggestion or composed word adds this much at once. Clipboard
// suggestions, extensions and writing assistants do, and may not call it a paste.
const burst=50
function change(prev:string,next:string){
  let start=0,a=prev.length,b=next.length
  while(start<a && start<b && next[start]===prev[start])start++
  while(a>start && b>start && prev[a-1]===next[b-1]){a--;b--}
  return {start,a,b}
}
export function pasted(prev:string,next:string,inputType?:string){
  if(/^insertFrom(Paste|Drop|Yank)/.test(inputType??''))return true
  if(inputType?.startsWith('history'))return false
  // A phone keyboard rewrites the phrase it is composing, for example to punctuate
  // speech. Count only what that adds.
  if(inputType==='insertCompositionText')return [...next].length-[...prev].length>burst
  const {start,b}=change(prev,next)
  return [...next.slice(start,b)].length>burst
}

export function record(d:Draft,kind:Kind,now=Date.now()){
  if(d.keystroke_log.length>=20000)return
  d.keystroke_log.push([d.last?Math.max(0,now-d.last):0,kind])
  d.last=now
}

// Compare just this edit. IMEs can replace a composition in one input event.
// Only the draft contains the text. No typed value goes into the log.
export function edit(d:Draft,next:string,inputType:string){
  const {start,a,b}=change(d.body,next)
  if(a>start)record(d,inputType?.includes('Forward')?'d':'b')
  for(const ch of next.slice(start,b))record(d,ch==='\n'?'n':'.!?'.includes(ch)?'s':'c')
  d.body=next
  // Nothing dictated is left once the text is gone. The typing log stays.
  if(!next.trim()){d.had_voice||=d.used_voice;d.used_voice=false}
  // Undo can bring dictated words back, and the marker with them.
  else if(d.had_voice && inputType?.startsWith('history') && b>start)d.used_voice=true
}
export function dictate(d:Draft,words:string){
  const next=d.body+(/\S$/.test(d.body)?' ':'')+words
  if([...next].length>5000)return false
  d.body=next
  d.used_voice=true
  return true
}
