'use client'
import Link from 'next/link'
import {useEffect,useRef,useState,type FormEvent} from 'react'
import {api,type Post} from './model'
import {Report} from './safety'
import {Icon,useSession} from './shell'
import {pasted,pasteShortcut} from './write/typing'

type Comment={id:string,body:string,user_id:string,username:string,display_name:string|null,created_at:string,
  thread_id?:string|null,reply_to?:string|null,reply_to_username?:string|null}
type Thread=Comment & {unavailable?:boolean,replies:Comment[],replies_cursor:string|null}
type Page={comments:Thread[],next_cursor:string|null,total:number}
const status=(e:unknown)=>(e as {status?:number}).status

function CommentForm({post,target,added,close,disabled,id,label}:{
  post:string,target?:Comment,added:(c:Comment)=>void,close?:()=>void,disabled?:boolean,id?:string,label:string
}){
  const {user,signIn}=useSession()
  // Kept only when a session ends while writing, so nothing is lost by signing in again.
  const key='longhand:reply:'+(target?.id??post)+':'+user!.id
  const [body,setBody]=useState('')
  const [saving,setSaving]=useState(false)
  const [hint,setHint]=useState('')
  const [problem,setProblem]=useState('')
  const box=useRef<HTMLTextAreaElement>(null)
  useEffect(()=>{
    try{setBody(sessionStorage.getItem(key)??'')}catch{}
    if(target)box.current?.focus()
  },[key])
  function refuse(e:{preventDefault():void}){e.preventDefault();setHint('pasting is off here, just type it out')}
  async function submit(e:FormEvent){
    e.preventDefault()
    if(!body.trim() || saving || disabled)return
    setSaving(true);setProblem('')
    try{
      const made=await api<Comment>('/posts/'+post+'/comments','POST',{body:body.trim(),...(target?{reply_to:target.id}:{})})
      try{sessionStorage.removeItem(key)}catch{}
      setBody('');added(made)
    }catch(e){
      if(status(e)===401){
        try{sessionStorage.setItem(key,body)}catch{}
        signIn({kind:'comment',id:post,reply:target?.id})
      }else setProblem((e as Error).message)
    }finally{setSaving(false)}
  }
  return <form className="reply" onSubmit={submit}>
    <textarea id={id} ref={box} rows={2} aria-label={label} placeholder={target?'reply to @'+target.username+'…':'write a comment…'}
      value={body} disabled={saving} onPaste={refuse} onDrop={refuse} onDragOver={e=>e.preventDefault()}
      onKeyDown={e=>{if(pasteShortcut(e))refuse(e)}}
      onChange={e=>{
        if(pasted(body,e.target.value,(e.nativeEvent as InputEvent).inputType)){refuse(e);return}
        setHint('')
        if([...e.target.value].length<=1000)setBody(e.target.value)
      }}/>
    {hint && <p role="status" className="muted">{hint}</p>}
    {problem && <p role="alert">{problem}</p>}
    <div className="row"><small>{[...body].length} / 1000</small>
      <span>{close && <button type="button" disabled={saving} onClick={close}>cancel</button>}
        <button className="primary" disabled={disabled || saving || !body.trim()}>{target?'post reply':'post comment'}</button></span>
    </div>
  </form>
}

export function Comments({post,count,onCount,single}:{post:Post,count:number,onCount:(n:number)=>void,single:boolean}){
  const {user,signIn}=useSession()
  const [items,setItems]=useState<Thread[]>([])
  const [cursor,setCursor]=useState<string|null>(null)
  const [loading,setLoading]=useState(true)
  const [saving,setSaving]=useState(false)
  const [problem,setProblem]=useState('')
  const [failed,setFailed]=useState(false)
  // The comment whose reply box is open, and the one a notification pointed at.
  const [answering,setAnswering]=useState<string|null>(null)
  const [focus,setFocus]=useState<string|null>(null)
  const root=useRef<HTMLElement>(null)
  const endpoint='/posts/'+post.id+'/comments'
  async function load(next:string|null,target?:string){
    setProblem('');setFailed(false);setLoading(true)
    try{
      const query=next?'?cursor='+encodeURIComponent(next):target?'?focus='+target:''
      const data=await api<Page>(endpoint+query)
      setItems(prev=>next?[...prev,...data.comments.filter(c=>!prev.some(old=>old.id===c.id))]:data.comments)
      onCount(data.total);setCursor(data.next_cursor)
      if(target && data.comments.some(c=>c.id===target || c.replies.some(r=>r.id===target)))setFocus(target)
    }catch(e){setProblem((e as Error).message);setFailed(true)}
    finally{setLoading(false)}
  }
  useEffect(()=>{
    const target=single?/^#comment-([0-9a-f-]{36})$/.exec(location.hash)?.[1]:undefined
    void load(null,target)
  },[endpoint,single])
  useEffect(()=>{
    if(!focus)return
    root.current?.querySelector('#comment-'+focus)?.scrollIntoView({block:'center'})
    // Someone who signed in to reply gets the box they asked for.
    try{
      if(user && sessionStorage.getItem('longhand:answer')===focus)setAnswering(focus)
      sessionStorage.removeItem('longhand:answer')
    }catch{}
  },[focus,user])
  useEffect(()=>{
    if(!user || !single || location.hash!=='#reply')return
    const box=root.current?.querySelector<HTMLElement>('#reply')
    box?.focus();box?.scrollIntoView({block:'center'})
  },[user,single])
  function answer(c:Comment){
    if(user){setAnswering(open=>open===c.id?null:c.id);return}
    signIn({kind:'comment',id:post.id,reply:c.id})
  }
  function added(c:Comment){
    setItems(old=>c.thread_id?old.map(t=>t.id===c.thread_id?{...t,replies:[...t.replies,c]}:t):[{...c,replies:[],replies_cursor:null},...old])
    onCount(count+1);setAnswering(null)
  }
  async function more(thread:Thread){
    setSaving(true);setProblem('')
    try{
      const data=await api<Pick<Thread,'replies'|'replies_cursor'>>(endpoint+'/'+thread.id+'/replies?cursor='+encodeURIComponent(thread.replies_cursor!))
      setItems(old=>old.map(t=>{
        if(t.id!==thread.id)return t
        // A reply just written here already sits at the end.
        const known=new Set(data.replies.map(r=>r.id))
        const all=[...t.replies.filter(r=>!known.has(r.id)),...data.replies].sort((a,b)=>a.created_at<b.created_at?-1:a.created_at>b.created_at?1:a.id<b.id?-1:1)
        return {...t,replies:all,replies_cursor:data.replies_cursor}
      }))
    }catch(e){setProblem((e as Error).message)}
    finally{setSaving(false)}
  }
  async function remove(id:string){
    if(!window.confirm('delete this comment?'))return
    setSaving(true);setProblem('')
    try{
      await api(endpoint+'/'+id,'DELETE')
      setItems(old=>old.map(t=>t.id===id?{...t,unavailable:true}:{...t,replies:t.replies.filter(r=>r.id!==id)})
        .filter(t=>!t.unavailable || t.replies.length))
      onCount(Math.max(0,count-1))
    }catch(e){
      if(status(e)===401)signIn({kind:'login'})
      else setProblem((e as Error).message)
    }finally{setSaving(false)}
  }
  function entry(c:Comment){
    return <>
      <div className={'response'+(c.id===focus?' focused':'')} id={'comment-'+c.id}>
        <Link href={'/u/'+c.username}>{c.display_name} @{c.username}</Link>
        <p dir="auto">{c.reply_to!==c.thread_id && c.reply_to_username && <Link className="answers" href={'/u/'+c.reply_to_username}>@{c.reply_to_username}</Link>}{c.body}</p>
        <div className="responseActions">
          <button aria-expanded={answering===c.id} aria-label={'reply to @'+c.username} onClick={()=>answer(c)}>reply</button>
          {(c.user_id===user?.id || user?.is_admin) && <button disabled={saving || loading} onClick={()=>remove(c.id)}>delete comment</button>}
          {c.user_id!==user?.id && <Report kind="comment" id={c.id}/>}
        </div>
      </div>
      {answering===c.id && user && <CommentForm key={c.id} post={post.id} target={c} added={added} close={()=>setAnswering(null)} label={'your reply to @'+c.username}/>}
    </>
  }
  return <section className="thread" aria-label="comments" ref={root}>
    {user?<CommentForm post={post.id} added={added} disabled={loading || failed} id={single?'reply':undefined} label="write a comment"/>:
      <button className="prompt" onClick={()=>signIn({kind:'comment',id:post.id})}><Icon name="comment"/>sign in or sign up to comment</button>}
    {problem && <p role="alert">{problem}</p>}
    {!items.length && !loading && !failed && <p className="muted">no comments yet</p>}
    {items.map(t=><div key={t.id} className="conversation">
      {t.unavailable?<p className="response muted">This comment isn’t available.</p>:entry(t)}
      {(t.replies.length>0 || t.replies_cursor) && <div className="replies" role="group" aria-label={t.unavailable?'replies':'replies to @'+t.username}>
        {t.replies.map(r=><div key={r.id}>{entry(r)}</div>)}
        {t.replies_cursor && <button disabled={saving || loading} onClick={()=>more(t)}>show more replies</button>}
      </div>}
    </div>)}
    {loading && <p role="status">loading comments…</p>}
    {(cursor||failed) && <button disabled={loading || saving} onClick={()=>load(cursor)}>{failed?'try again':'older comments'}</button>}
  </section>
}
