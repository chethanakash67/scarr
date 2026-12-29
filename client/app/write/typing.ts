/** Choices with one value, and when each was made: the kind of experience, the story this one answers,
 * and 'yes' for posting without a name and for letting Scarr share it. */
/** The choice and when it was made. Drafts from before ticks were counted may hold a third number. */
type Pick=[string|null,number,number?]
export type Picked={type?:Pick,related?:Pick,anonymous?:Pick,sharing?:Pick}
/** How often each tab changed a draft. */
export type Clock=Record<string,number>
/** Which ticks of "Post anonymously" reach a text, by who made them, and which of those were undone on
 * this very text. It is anonymous while one of them was not. */
export type Veil={ticks?:Clock,undone?:Clock}
/** A whole draft that was set aside because two tabs changed it at the same time. */
export type Version=Veil & {did?:string,body:string,tags:string[],type?:string|null,related?:string|null,anonymous?:string|null,sharing?:string|null,keystroke_log:[number,Kind][],used_voice:boolean,voice_log?:[number,number][],at?:number}
type Kind='c'|'s'|'b'|'d'|'n'|'p'|'f'|'g'
export type Draft=Veil & {body:string,keystroke_log:[number,Kind][],used_voice:boolean,last:number,tag?:string,tags?:string[],voice_log?:[number,number][],
  // The last texts that were deleted completely, for undo. `run` is the text before the current deletions.
  cleared?:{text:string,voice:boolean,log:[number,number][]}[],run?:string,
  // Kept by shared-draft.ts: which draft this is, who changed it, when, each tag's last change and texts set aside.
  did?:string,clock?:Clock,at?:number,tagged?:Record<string,[0|1,number]>,picked?:Picked,others?:Version[]}
export const empty=():Draft=>({body:'',used_voice:false,keystroke_log:[],last:0})
export const blocked=/^(insertFromPaste|insertFromDrop|insertFromYank)/
// Choosing a correction from the browser's spelling menu. A rewritten sentence is not one.
export const correction=(text:string)=>[...text].length<=30 && text.trim().split(/\s+/).length<=3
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
  if(inputType==='insertReplacementText')return !correction(next.slice(start,b))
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
  // Undo and redo bring back text that was logged when it was first typed or spoken.
  if(!inputType?.startsWith('history'))for(const ch of next.slice(start,b))record(d,ch==='\n'?'n':'.!?'.includes(ch)?'s':'c')
  const before=d.body
  d.body=next
  // Backspacing leaves one letter just before the end, so remember where the deleting began.
  const run=d.run??before
  if(b>start)delete d.run
  else d.run=run
  // Nothing dictated is left once the text is gone. The typing log stays.
  if(!next.trim()){
    if(before.trim())d.cleared=[...d.cleared??[],{text:run,voice:d.used_voice,log:d.voice_log??[]}].slice(-6)
    // Speech that was deleted must not count towards what is said next.
    d.used_voice=false;d.voice_log=[]
    delete d.run
  }
  // Undo can bring back text that was deleted completely. It was dictated only if that text was.
  else if(!before.trim() && inputType?.startsWith('history')){
    const back=[...d.cleared??[]].reverse().find(c=>c.text.includes(next.trim()))
    if(back?.voice){d.used_voice=true;d.voice_log=back.log}
  }
}
