'use client'
import {useEffect,useRef,useState,type FormEvent} from 'react'
import {api,type Post} from './model'
import {Modal,useSession} from './shell'
import {TagPicker} from './tag-picker'
import {KindPicker} from './kind-picker'
import {kindOf} from './kinds'
import {cleanTags,tagNames} from './tags'
import {edit,empty,pasted,pasteShortcut,record,type Draft} from './write/typing'

export type Edited=Pick<Post,'body'|'tags'|'score'|'made'|'revision'|'experience_type'>
type Kept={from:string,draft:Draft,tags:string[]|null,kind?:string|null}
/** Null when the post has a mix from before that can no longer be chosen. It then stays as it is. */
function offered(tags:string[]=[]){
  const now=cleanTags(tags)
  return now.join()===tags.join()?now:null
}
// Kept only when a session ends while editing, so signing in again loses nothing.
const place=(post:string,user:string)=>'longhand:edit:'+post+':'+user
export function hasKeptEdit(post:string,user:string){
  try{return !!sessionStorage.getItem(place(post,user))}catch{return false}
}
function takeKept(post:Post,key:string):Kept|null{
  try{
    const kept=JSON.parse(sessionStorage.getItem(key)??'null')
    sessionStorage.removeItem(key)
    return typeof kept?.draft?.body==='string'?kept:null
  }catch{return null}
}

/** Corrects a published post. Only what is typed here is sent, never the first typing log. */
export function EditPost({post,close,saved}:{post:Post,close:()=>void,saved:(next:Edited)=>void}){
  const {user,signIn}=useSession()
  const key=place(post.id,user!.id)
  const draft=useRef<Draft>({...empty(),body:post.body,last:Date.now()})
  const [text,setText]=useState(post.body)
  const [tags,setTags]=useState(()=>offered(post.tags))
  const [kind,setKind]=useState(()=>kindOf(post.experience_type))
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [now,setNow]=useState(()=>Date.now())
  // The version these changes start from, one saved elsewhere since, and text set aside for it.
  const [base,setBase]=useState<Edited>(post)
  const [newer,setNewer]=useState<Edited|null>(null)
  const [mine,setMine]=useState<string|null>(null)
  const count=[...text.trim()].length
  const changed=text.trim()!==base.body || (tags!==null && tags.join()!==(base.tags??[]).join()) || kind!==(base.experience_type??null)
  const minutes=Math.ceil((Date.parse(post.editable_until??'')-now)/60000)
  useEffect(()=>{
    const kept=takeKept(post,key)
    if(kept?.from===post.body){draft.current=kept.draft;setText(kept.draft.body);setTags(kept.tags && cleanTags(kept.tags));if(kept.kind!==undefined)setKind(kindOf(kept.kind))}
    // The post changed while they were signed out. Their words are shown, not dropped.
    else if(kept)setMine(kept.draft.body)
    const timer=setInterval(()=>setNow(Date.now()),10000)
    const away=()=>record(draft.current,'f'),back=()=>record(draft.current,'g')
    window.addEventListener('blur',away);window.addEventListener('focus',back)
    return ()=>{clearInterval(timer);window.removeEventListener('blur',away);window.removeEventListener('focus',back)}
  },[])
  function refuse(e:{preventDefault():void}){
    e.preventDefault();record(draft.current,'p')
    setMessage('Pasting is off here. Type your changes.')
  }
  function leave(){
    if(busy || ((changed || mine!==null) && !window.confirm('Leave without saving your changes?')))return
    const current=newer??base
    if(current.revision===post.revision)close()
    else saved(current)
  }
  function restart(from:Edited){
    setMine(text);setNewer(null);setBase(from);setMessage('')
    draft.current={...empty(),body:from.body,last:Date.now()}
    setText(from.body);setTags(offered(from.tags));setKind(kindOf(from.experience_type))
  }
  async function save(e:FormEvent){
    e.preventDefault()
    if(busy || newer || !changed || count<80 || count>5000)return
    setBusy(true);setMessage('')
    try{
      saved(await api<Edited>('/posts/'+post.id,'PATCH',{body:draft.current.body,keystroke_log:draft.current.keystroke_log,...(tags?{tags}:{}),experience_type:kind,revision:base.revision??undefined}))
    }catch(e){
      setBusy(false)
      const {status,code,latest}=e as {status?:number,code?:string,latest?:Edited}
      if(code==='edited_elsewhere' && latest){setNewer(latest);setMessage((e as Error).message)}
      else if(status===401 || code==='other_account'){
        try{sessionStorage.setItem(key,JSON.stringify({from:base.body,draft:draft.current,tags,kind}))}catch{}
        signIn({kind:'resume',id:user!.id,switched:status!==401})
      }else setMessage((e as Error).message)
    }
  }
  return <Modal title="Edit post" close={leave} keepOpen>
    <form className="editPost" onSubmit={save}>
      <textarea aria-label="your experience" rows={9} value={text} readOnly={busy || !!newer} autoComplete="off" spellCheck dir="auto"
        onPaste={refuse} onDrop={refuse} onDragOver={e=>e.preventDefault()} onKeyDown={e=>{if(pasteShortcut(e))refuse(e)}}
        onChange={e=>{
          const next=e.target.value,kind=(e.nativeEvent as InputEvent).inputType
          if(pasted(draft.current.body,next,kind)){refuse(e);return}
          if([...next].length>5000){setMessage('5,000 characters is the limit.');return}
          setMessage('');edit(draft.current,next,kind);setText(next)
        }}/>
      <div className="row"><small>{minutes>0?'You can save changes for '+minutes+(minutes===1?' more minute':' more minutes'):'The 30 minutes for editing are over'}</small><small>{count} / 5000</small></div>
      {post.is_anonymous && <p className="muted">This story stays anonymous. Your name isn’t shown, and that can’t be changed.</p>}
      <KindPicker value={kind} disabled={busy || !!newer} onChange={setKind}/>
      {tags?<TagPicker value={tags} disabled={busy || !!newer} onChange={setTags}/>:
        <div className="tagPicker keptTags" role="group" aria-label="Tags"><div className="tagRow">{base.tags!.map(t=><span key={t} className="keptTag">{tagNames[t]??t}</span>)}
          <button type="button" className="addTag" disabled={busy || !!newer} onClick={()=>setTags(cleanTags(base.tags))}>Change tags</button></div>
          <small>These stay as they are. If you change them, a story can have one topic and one detail.</small></div>}
      {(message || count<80) && <p role="alert">{message || (80-count)+' more characters needed'}</p>}
      {newer && <div className="versions"><h3>The saved version</h3><blockquote dir="auto">{newer.body}</blockquote>
        {!!newer.tags?.length && <p>Tags: {newer.tags.map(t=>tagNames[t]??t).join(', ')}</p>}
        <p>Your own text is above. Start from the saved version to add your changes to it. Your text stays in view while you do.</p>
        <button type="button" onClick={()=>restart(newer)}>Start from the saved version</button></div>}
      {mine!==null && !newer && <div className="versions"><h3>Your unsaved text</h3><blockquote dir="auto">{mine}</blockquote></div>}
      <div className="row"><button type="button" disabled={busy} onClick={leave}>cancel</button>
        <button className="primary" disabled={busy || !!newer || !changed || count<80 || count>5000}>{busy?'saving…':'save changes'}</button></div>
    </form>
  </Modal>
}
