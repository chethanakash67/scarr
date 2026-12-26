'use client'
import {useEffect,useRef,useState,type FormEvent} from 'react'
import {api,type Post} from './model'
import {Modal,useSession} from './shell'
import {TagPicker} from './tag-picker'
import {cleanTags} from './tags'
import {edit,empty,pasted,pasteShortcut,record,type Draft} from './write/typing'

export type Edited=Pick<Post,'body'|'tags'|'score'|'made'>
type Kept={from:string,draft:Draft,tags:string[]}
// Kept only when a session ends while editing, so signing in again loses nothing.
const place=(post:string,user:string)=>'longhand:edit:'+post+':'+user
export function hasKeptEdit(post:string,user:string){
  try{return !!sessionStorage.getItem(place(post,user))}catch{return false}
}
function takeKept(post:Post,key:string):Kept|null{
  try{
    const kept=JSON.parse(sessionStorage.getItem(key)??'null')
    sessionStorage.removeItem(key)
    return kept && kept.from===post.body?kept:null
  }catch{return null}
}

/** Corrects a published post. Only what is typed here is sent, never the first typing log. */
export function EditPost({post,close,saved}:{post:Post,close:()=>void,saved:(next:Edited)=>void}){
  const {user,signIn}=useSession()
  const key=place(post.id,user!.id)
  const draft=useRef<Draft>({...empty(),body:post.body,last:Date.now()})
  const [text,setText]=useState(post.body)
  const [tags,setTags]=useState(()=>cleanTags(post.tags??[]))
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [now,setNow]=useState(()=>Date.now())
  const count=[...text.trim()].length
  const changed=text.trim()!==post.body || tags.join()!==(post.tags??[]).join()
  const minutes=Math.ceil((Date.parse(post.editable_until??'')-now)/60000)
  useEffect(()=>{
    const kept=takeKept(post,key)
    if(kept){draft.current=kept.draft;setText(kept.draft.body);setTags(cleanTags(kept.tags))}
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
    if(!busy && (!changed || window.confirm('Leave without saving your changes?')))close()
  }
  async function save(e:FormEvent){
    e.preventDefault()
    if(busy || !changed || count<80 || count>5000)return
    setBusy(true);setMessage('')
    try{
      saved(await api<Edited>('/posts/'+post.id,'PATCH',{body:draft.current.body,keystroke_log:draft.current.keystroke_log,tags}))
    }catch(e){
      setBusy(false)
      if((e as {status?:number}).status===401){
        try{sessionStorage.setItem(key,JSON.stringify({from:post.body,draft:draft.current,tags}))}catch{}
        signIn({kind:'resume',id:user!.id})
      }else setMessage((e as Error).message)
    }
  }
  return <Modal title="Edit post" close={leave} keepOpen>
    <form className="editPost" onSubmit={save}>
      <textarea aria-label="your experience" rows={9} value={text} readOnly={busy} autoComplete="off" spellCheck dir="auto"
        onPaste={refuse} onDrop={refuse} onDragOver={e=>e.preventDefault()} onKeyDown={e=>{if(pasteShortcut(e))refuse(e)}}
        onChange={e=>{
          const next=e.target.value,kind=(e.nativeEvent as InputEvent).inputType
          if(pasted(draft.current.body,next,kind)){refuse(e);return}
          if([...next].length>5000){setMessage('5,000 characters is the limit.');return}
          setMessage('');edit(draft.current,next,kind);setText(next)
        }}/>
      <div className="row"><small>{minutes>0?'You can save changes for '+minutes+(minutes===1?' more minute':' more minutes'):'The 30 minutes for editing are over'}</small><small>{count} / 5000</small></div>
      <TagPicker value={tags} disabled={busy} onChange={setTags}/>
      {(message || count<80) && <p role="alert">{message || (80-count)+' more characters needed'}</p>}
      <div className="row"><button type="button" disabled={busy} onClick={leave}>cancel</button>
        <button className="primary" disabled={busy || !changed || count<80 || count>5000}>{busy?'saving…':'save changes'}</button></div>
    </form>
  </Modal>
}
