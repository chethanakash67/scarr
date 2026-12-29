'use client'
import Link from 'next/link'
import {useEffect,useRef,useState,type FormEvent} from 'react'
import {api,type Post} from './model'
import {StoryAuthor,called} from './anonymous'
import {Decide,deleteComment} from './moderation'
import {Report} from './safety'
import {Icon,useSession} from './shell'
import {pasted,pasteShortcut} from './write/typing'

// The writer of an anonymous story has no name on their comments there. by_author marks them.
type Comment={id:string,body:string,user_id:string|null,username:string|null,by_author?:boolean,is_mine?:boolean,reply_to_author?:boolean,display_name:string|null,created_at:string,
  thread_id?:string|null,reply_to?:string|null,reply_to_username?:string|null}
type Thread=Comment & {unavailable?:boolean,replies:Comment[],replies_cursor:string|null,earlier_cursor?:string|null}
type Page={comments:Thread[],next_cursor:string|null,total:number,found?:boolean}
// Unsent comments, kept for this tab until they are sent or cancelled. Each belongs to one
// member and one comment or post. The map stands in when the browser refuses storage.
const unsent=new Map<string,string>()
function keepText(key:string,text:string){
  if(text)unsent.set(key,text)
  else unsent.delete(key)
  try{text?sessionStorage.setItem(key,text):sessionStorage.removeItem(key)}catch{}
}
function keptText(key:string){
  try{return sessionStorage.getItem(key)??unsent.get(key)??''}catch{return unsent.get(key)??''}
}
/** One ID for each comment someone means to post. It is kept with the text, so trying again after a
 * lost answer, even after a reload, finds the comment instead of adding a second one. */
function attempt(key:string){
  const had=keptText(key+':id')
  if(had)return had
  // randomUUID is missing on plain http addresses.
  const b=crypto.getRandomValues(new Uint8Array(16));b[6]=b[6]&15|64;b[8]=b[8]&63|128
  const id=[...b].map(x=>x.toString(16).padStart(2,'0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})/,'$1-$2-$3-$4-')
  keepText(key+':id',id)
  return id
}
const forget=(key:string)=>{keepText(key,'');keepText(key+':id','')}
const status=(e:unknown)=>(e as {status?:number}).status

function CommentForm({post,target,added,arrived,close,disabled,id,label,hidden}:{
  hidden:boolean,post:string,target?:Comment,added:(c:Comment)=>void,arrived:(c:Comment)=>void,close?:()=>void,disabled?:boolean,id?:string,label:string
}){
  const {user,signIn}=useSession()
  const key='longhand:reply:'+(target?.id??post)+':'+user!.id
  const [body,setBody]=useState('')
  const [saving,setSaving]=useState(false)
  const [hint,setHint]=useState('')
  const [problem,setProblem]=useState('')
  const box=useRef<HTMLTextAreaElement>(null)
  useEffect(()=>{
    setBody(keptText(key))
    if(target)box.current?.focus()
  },[key])
  function refuse(e:{preventDefault():void}){e.preventDefault();setHint('pasting is off here, just type it out')}
  async function submit(e:FormEvent){
    e.preventDefault()
    if(!body.trim() || saving || disabled)return
    setSaving(true);setProblem('')
    try{
      const made=await api<Comment>('/posts/'+post+'/comments','POST',{body:body.trim(),submission_id:attempt(key),...(target?{reply_to:target.id}:{})})
      forget(key)
      setBody('');added(made)
    }catch(e){
      if(status(e)===401)signIn({kind:'comment',id:post,reply:target?.id})
      else{
        // The first attempt did arrive. Posting again is a comment of its own.
        const {code,latest}=e as {code?:string,latest?:Comment}
        if(code==='comment_posted' || code==='comment_deleted')keepText(key+':id','')
        if(latest && code==='comment_posted')arrived(latest)
        setProblem((e as Error).message)
      }
    }finally{setSaving(false)}
  }
  return <form className="reply" onSubmit={submit}>
    <textarea id={id} ref={box} rows={2} aria-label={label} placeholder={target?'reply to '+called(target.username)+'…':'write a comment…'}
      value={body} disabled={saving} onPaste={refuse} onDrop={refuse} onDragOver={e=>e.preventDefault()}
      onKeyDown={e=>{if(pasteShortcut(e))refuse(e)}}
      onChange={e=>{
        if(pasted(body,e.target.value,(e.nativeEvent as InputEvent).inputType)){refuse(e);return}
        setHint('')
        if([...e.target.value].length<=1000){setBody(e.target.value);keepText(key,e.target.value)}
      }}/>
    {hint && <p role="status" className="muted">{hint}</p>}
    {problem && <p role="alert">{problem}</p>}
    {hidden && <p className="replyingAs">Commenting as <StoryAuthor/></p>}
    <div className="row"><small>{[...body].length} / 1000</small>
      <span>{close && <button type="button" disabled={saving} onClick={()=>{forget(key);close()}}>cancel</button>}
        <button className="primary" disabled={disabled || saving || !body.trim()}>{target?'post reply':'post comment'}</button></span>
    </div>
  </form>
}

export function Comments({post,count,onCount,single}:{post:Post,count:number,onCount:(n:number)=>void,single:boolean}){
  const {user,signIn}=useSession()
  const own=(c:Comment)=>!!user && !!c.is_mine
  // Whoever wrote an anonymous story stays anonymous when they comment on it.
  const hidden=!!user && !!post.is_anonymous && !!post.is_mine
  const [items,setItems]=useState<Thread[]>([])
  const [cursor,setCursor]=useState<string|null>(null)
  const [loading,setLoading]=useState(true)
  const [saving,setSaving]=useState(false)
  const [problem,setProblem]=useState('')
  const [failed,setFailed]=useState(false)
  // The comment whose reply box is open, and the one a notification pointed at.
  const [answering,setAnswering]=useState<string|null>(null)
  // `at` changes every time, so opening the same link again scrolls to it again.
  const [focus,setFocus]=useState<{id:string,at:number}|null>(null)
  const [gone,setGone]=useState(false)
  const request=useRef(0)
  // What was asked for last, so trying again asks for the same.
  const wantedLast=useRef<[string|null,string?]>([null])
  const shown=useRef(items)
  shown.current=items
  const root=useRef<HTMLElement>(null)
  const endpoint='/posts/'+post.id+'/comments'
  async function load(next:string|null,target?:string){
    // Only the newest request counts. A link followed meanwhile asks for something else.
    const mine=++request.current
    wantedLast.current=[next,target]
    setProblem('');setFailed(false);setLoading(true)
    try{
      const query=next?'?cursor='+encodeURIComponent(next):target?'?focus='+target:''
      const data=await api<Page>(endpoint+query)
      if(mine!==request.current)return
      setItems(prev=>next?[...prev,...data.comments.filter(c=>!prev.some(old=>old.id===c.id))]:data.comments)
      onCount(data.total);setCursor(data.next_cursor)
      if(target){
        setGone(data.found===false)
        setFocus(data.found===false?null:{id:target,at:mine})
      }
    }catch(e){if(mine===request.current){setProblem((e as Error).message);setFailed(true)}}
    finally{if(mine===request.current)setLoading(false)}
  }
  useEffect(()=>{
    const wanted=()=>single?/^#comment-([0-9a-f-]{36})$/.exec(location.hash)?.[1]:undefined
    void load(null,wanted())
    // Another comment link on the same post changes only the end of the address.
    const moved=()=>{
      const target=wanted()
      if(!target)return
      if(shown.current.some(c=>(c.id===target && !c.unavailable) || c.replies.some(r=>r.id===target))){
        // Whatever is still loading was asked for before this link.
        request.current++;setLoading(false);setGone(false);setFocus({id:target,at:request.current})
      }else void load(null,target)
    }
    window.addEventListener('hashchange',moved)
    return ()=>{request.current++;window.removeEventListener('hashchange',moved)}
  },[endpoint,single])
  useEffect(()=>{
    if(!focus)return
    root.current?.querySelector('#comment-'+focus.id)?.scrollIntoView({block:'center'})
    // Someone who signed in to reply gets the box they asked for.
    try{
      if(user && sessionStorage.getItem('longhand:answer')===focus.id)setAnswering(focus.id)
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
  /** Shows a new comment. One from an earlier attempt may be in the list already. */
  function arrived(c:Comment){
    if(items.some(t=>t.id===c.id || t.replies.some(r=>r.id===c.id)))return
    setItems(old=>c.thread_id?old.map(t=>t.id===c.thread_id?{...t,replies:[...t.replies,c]}:t):[{...c,replies:[],replies_cursor:null},...old])
    onCount(count+1)
  }
  function added(c:Comment){arrived(c);setAnswering(null)}
  async function more(thread:Thread,before=false){
    setSaving(true);setProblem('')
    try{
      const data=await api<Pick<Thread,'replies'|'replies_cursor'|'earlier_cursor'>>(endpoint+'/'+thread.id+'/replies?'+(before?'before='+encodeURIComponent(thread.earlier_cursor!):'cursor='+encodeURIComponent(thread.replies_cursor!)))
      setItems(old=>old.map(t=>{
        if(t.id!==thread.id)return t
        // A reply just written here already sits at the end.
        const known=new Set(data.replies.map(r=>r.id))
        const all=[...t.replies.filter(r=>!known.has(r.id)),...data.replies].sort((a,b)=>a.created_at<b.created_at?-1:a.created_at>b.created_at?1:a.id<b.id?-1:1)
        return {...t,replies:all,...(before?{earlier_cursor:data.earlier_cursor}:{replies_cursor:data.replies_cursor})}
      }).filter(worthKeeping))
    }catch(e){setProblem((e as Error).message)}
    finally{setSaving(false)}
  }
  // A deleted comment keeps its place while replies to it remain, also ones not loaded yet.
  function worthKeeping(t:Thread){return !t.unavailable || t.replies.length>0 || !!t.replies_cursor || !!t.earlier_cursor}
  const [removing,setRemoving]=useState<Comment|null>(null)
  function removed(id:string){
    setItems(old=>old.map(t=>t.id===id?{...t,unavailable:true}:{...t,replies:t.replies.filter(r=>r.id!==id)})
      .filter(worthKeeping))
    onCount(Math.max(0,count-1))
  }
  async function remove(id:string){
    if(!window.confirm('delete this comment?'))return
    setSaving(true);setProblem('')
    try{
      await api(endpoint+'/'+id,'DELETE')
      removed(id)
    }catch(e){
      if(status(e)===401)signIn({kind:'login'})
      else setProblem((e as Error).message)
    }finally{setSaving(false)}
  }
  function entry(c:Comment){
    return <>
      <div className={'response'+(c.id===focus?.id?' focused':'')} id={'comment-'+c.id}>
        {c.username?<Link href={'/u/'+c.username}>{c.display_name} @{c.username}</Link>:<StoryAuthor/>}
        <p dir="auto">{c.reply_to!==c.thread_id && c.reply_to_username && <Link className="answers" href={'/u/'+c.reply_to_username}>@{c.reply_to_username}</Link>}{c.reply_to!==c.thread_id && c.reply_to_author && <span className="answers">the author</span>}{c.body}</p>
        <div className="responseActions">
          <button aria-expanded={answering===c.id} aria-label={'reply to '+called(c.username)} onClick={()=>answer(c)}>reply</button>
          {(own(c) || user?.is_admin) && <button disabled={saving || loading} onClick={()=>own(c)?remove(c.id):setRemoving(c)}>delete comment</button>}
          {!own(c) && <Report kind="comment" id={c.id}/>}
        </div>
      </div>
      {answering===c.id && user && <CommentForm key={c.id} hidden={hidden} post={post.id} target={c} added={added} arrived={arrived} close={()=>setAnswering(null)} label={'your reply to '+called(c.username)}/>}
    </>
  }
  return <section className="thread" aria-label="comments" ref={root}>
    {user?<CommentForm hidden={hidden} post={post.id} added={added} arrived={arrived} disabled={loading || failed} id={single?'reply':undefined} label="write a comment"/>:
      <button className="prompt" onClick={()=>signIn({kind:'comment',id:post.id})}><Icon name="comment"/>sign in or sign up to comment</button>}
    {problem && <p role="alert">{problem}</p>}
    {removing && <Decide decision={deleteComment(post.id,removing.id,removing.username)} close={()=>setRemoving(null)} done={()=>{removed(removing.id);setRemoving(null)}}/>}
    {gone && <p role="status" className="muted">The comment you were looking for isn’t available any more.</p>}
    {!items.length && !cursor && !loading && !failed && <p className="muted">no comments yet</p>}
    {items.map(t=><div key={t.id} className="conversation">
      {t.unavailable?<p className="response muted">This comment isn’t available.</p>:entry(t)}
      {(t.replies.length>0 || t.replies_cursor || t.earlier_cursor) && <div className="replies" role="group" aria-label={t.unavailable?'replies':'replies to '+called(t.username)}>
        {t.earlier_cursor && <button disabled={saving || loading} onClick={()=>more(t,true)}>show earlier replies</button>}
        {t.replies.map(r=><div key={r.id}>{entry(r)}</div>)}
        {t.replies_cursor && <button disabled={saving || loading} onClick={()=>more(t)}>show more replies</button>}
      </div>}
    </div>)}
    {loading && <p role="status">loading comments…</p>}
    {(cursor||failed) && <button disabled={loading || saving} onClick={()=>failed?load(...wantedLast.current):load(cursor)}>{failed?'try again':'older comments'}</button>}
  </section>
}
