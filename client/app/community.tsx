'use client'
import Link from 'next/link'
import {useEffect,useState,useRef,type FormEvent} from 'react'
import {usePathname} from 'next/navigation'
import {api,type User,type Profile,type Post} from './model'
import {Icon,Modal,useSession} from './shell'

import {Cover,Glyph} from './profile-art'
import {ProfileSettings} from './profile-editor'
import {AdminPanel} from './admin'
import {MemberSafety,Report,Unblock} from './safety'
import {pasted,pasteShortcut} from './write/typing'

export function Initial({name,id,version}:{name:string,id?:string,version?:string|null}){
  const image=version && id?'/api/avatars/'+id+'/'+version:null
  return <span aria-hidden="true" className={'initial ink'+(name.charCodeAt(0)%5)}
    style={image?{backgroundImage:'url('+image+')',backgroundSize:'cover',backgroundPosition:'center'}:{}}>{!image && Array.from(name)[0]?.toUpperCase()}</span>
}
function Portrait({p}:{p:User}){
  return <Initial name={p.display_name||p.username} id={p.id} version={p.avatar_version}/>
}

type Person=User & {followed_by_me:boolean,post_count?:number}
type ListKind='followers'|'following'

export function Follow({person}:{person:Person}){
  const {user,signIn,changes,update}=useSession()
  const following=changes[person.id]?.followed_by_me??person.followed_by_me
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  if(user?.id===person.id)return null
  function authenticate(){signIn({kind:'follow',username:person.username,remove:following})}
  async function toggle(){
    if(!user){authenticate();return}
    setError('');setBusy(true)
    try{
      update(await api<Profile>('/users/'+person.username+'/follow',following?'DELETE':'POST'),true)
    }catch(e){
      if((e as {status:number}).status===401)authenticate()
      else setError((e as Error).message)
    }finally{setBusy(false)}
  }
  return <div className="followControl">
    <button className="follow" disabled={busy} aria-pressed={following} aria-label={(following?'unfollow @':'follow @')+person.username}
      onClick={toggle}>{following?'unfollow':'+ follow'}</button>
    {error && <small role="alert">{error}</small>}
  </div>
}

function Network({handle,kind,close}:{handle:string,kind:ListKind,close:()=>void}){
  const [people,setPeople]=useState<User[]>([])
  const [cursor,setCursor]=useState<string|null>(null)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(true)
  const path=usePathname()
  const initialPath=useRef(path)
  useEffect(()=>{if(path!==initialPath.current)close()},[path,close])
  async function load(next:string|null){
    setBusy(true);setError('')
    try{
      const endpoint='/users/'+handle+'/'+kind
      const r=await api<{people:User[],next_cursor:string|null}>(endpoint+(next?'?cursor='+encodeURIComponent(next):''))
      setPeople(old=>next?[...old,...r.people]:r.people)
      setCursor(r.next_cursor)
    }catch(e){setError((e as Error).message)}
    finally{setBusy(false)}
  }
  useEffect(()=>{void load(null)},[handle,kind])
  return <Modal title={kind} close={close}>
    <p className="muted">@{handle}</p>
    {people.map(p=><Link className="person" href={'/u/'+p.username} onClick={close} key={p.id}>
      <Portrait p={p}/><span>{p.display_name}<small>@{p.username}</small></span><Icon name="arrow"/></Link>)}
    {!people.length && !busy && !error && <p>{kind==='followers'?'no followers yet':'not following anyone yet'}</p>}
    {busy && <p role="status">loading…</p>}
    {error && <p role="alert">{error}</p>}
    {(cursor || error) && <button disabled={busy} onClick={()=>load(cursor)}>{error?'try again':'load more'}</button>}
  </Modal>
}

export function DeleteAccount({person,close,done}:{person:User,close:()=>void,done?:()=>void}){
  const [confirmation,setConfirmation]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const {user}=useSession()
  async function remove(e:FormEvent){
    e.preventDefault()
    if(busy || confirmation!==person.username)return
    setBusy(true)
    try{
      await api('/admin/users/'+person.id,'DELETE')
      if(done && user?.id!==person.id)done()
      else location.replace('/')
    }catch(e){setError((e as Error).message);setBusy(false)}
  }
  return <Modal title="delete account?" close={()=>{if(!busy)close()}}>
    <p>This permanently removes @{person.username} and their posts, comments, likes, follows and appreciations.
      {user?.id===person.id && ' This is your own account. You will be signed out.'}</p>
    <form onSubmit={remove}>
      <label>Type <b>{person.username}</b> to confirm
        <input autoComplete="off" value={confirmation} onChange={e=>setConfirmation(e.target.value)} required readOnly={busy}/>
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy || confirmation!==person.username}>{busy?'deleting...':'delete account permanently'}</button>
      <button type="button" disabled={busy} onClick={close}>cancel</button>
    </form>
  </Modal>
}

function Appreciate({p}:{p:Profile}){
  const {user,signIn,update}=useSession()
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function toggle(){
    if(!user){signIn({kind:'appreciate',id:p.id});return}
    setBusy(true);setError('')
    try{update(await api<Profile>('/accounts/'+p.id+'/appreciation',p.appreciated_by_me?'DELETE':'POST'))}
    catch(e){
      if((e as {status:number}).status===401)signIn(p.appreciated_by_me?{kind:'login'}:{kind:'appreciate',id:p.id})
      else setError((e as Error).message)
    }finally{setBusy(false)}
  }
  return <>
    <button className="appreciate" aria-pressed={p.appreciated_by_me} disabled={busy}
      title={p.appreciated_by_me?'Undo appreciation':'Help this writer reach more readers'} onClick={toggle}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill={p.appreciated_by_me?'currentColor':'none'} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
        <path d="M12 2l3 6.4 7 1-5 5 1.2 7-6.2-3.3-6.2 3.3 1.2-7-5-5 7-1Z"/>
      </svg>{p.appreciated_by_me?'Appreciated':'Appreciate'}
    </button>
    {error && <small role="alert">{error}</small>}
  </>
}

export function ProfileCard({profile,side=false,onEdit,onPosts}:{profile:Profile,side?:boolean,onEdit?:()=>void,onPosts?:()=>void}){
  const {changes,user}=useSession()
  const [deleting,setDeleting]=useState(false)
  const [dialog,setDialog]=useState<'settings'|'admin'|null>(null)
  const [copied,setCopied]=useState(false)
  const [list,setList]=useState<ListKind|null>(null)
  const p=changes[profile.id]??profile
  const own=user?.id===p.id
  const path='/u/'+p.username
  const joined=new Date(p.created_at).toLocaleDateString('en-US',{month:'short',year:'numeric',timeZone:'UTC'})
  async function share(){
    const url=location.origin+path
    try{
      if(navigator.share){await navigator.share({title:p.display_name||p.username,url});return}
      await navigator.clipboard.writeText(url)
      setCopied(true);setTimeout(()=>setCopied(false),2500)
    }catch(e){if((e as Error).name!=='AbortError')window.prompt('Copy profile link',url)}
  }
  return <section className={'identity panel '+(side?'mine':'publicProfile')} aria-label={side?'my profile summary':'writer profile'}>
    <Cover theme={p.theme} url={p.cover_version?'/api/covers/'+p.id+'/'+p.cover_version:null}/>
    {side?<div className="personHeader">
      <Portrait p={p}/>
      <div><Link href={path}>{p.display_name||'@'+p.username}</Link>
        {p.display_name && <small>@{p.username}</small>}</div>
      {p.headline && <p>{p.headline}</p>}
    </div>:<>
      <div className="identityTop">
        <Portrait p={p}/>
        <div className="profileActions">
          {own?<><button className="primary" onClick={onEdit}><Icon name="write"/>Edit profile</button>
            <button onClick={()=>setDialog('settings')}><Icon name="sliders"/>Settings</button></>:
            p.blocked_by_me?<Unblock person={p} done={()=>location.reload()}/>:<><Follow person={p}/><Appreciate p={p}/></>}
          <button aria-label="Share profile" title="Share profile" onClick={share}><Icon name="link"/>{copied?'Copied':'Share'}</button>
        </div>
      </div>
      <div className="nameLine"><h1 dir="auto">{p.display_name||'@'+p.username}</h1>
        {p.writer.pronouns && <span>{p.writer.pronouns}</span>}
      </div>
      {p.display_name && <span className="handle">@{p.username}</span>}
      {p.headline && <p className="headline" dir="auto">{p.headline}</p>}
      <div className="facts">
        {p.location && <span><Glyph name="location"/>{p.location}</span>}
        {p.website && <a href={p.website} target="_blank" rel="nofollow noopener noreferrer"><Icon name="link"/>{p.website.replace(/^https?:\/\//i,'')}</a>}
        {p.birthday && <span><Glyph name="cake"/>{p.birthday}</span>}
        <span><Glyph name="date"/>Joined {joined}</span>
        {p.average_score!==null && <span>{p.average_score} avg. typing score</span>}
      </div>
      {!own && <MemberSafety person={p}/>}
    </>}
    <div className="numbers">
      <Link href={side?path:'#writing'} onClick={onPosts}><b>{p.post_count}</b>posts</Link>
      <button onClick={()=>setList('followers')}><b>{p.follower_count}</b>followers</button>
      <button onClick={()=>setList('following')}><b>{p.following_count}</b>following</button>
      <span title="Appreciations received"><b>{p.appreciation_count}</b>appreciations</span>
    </div>
    {side && <div className="shortcuts"><Link href={path}>View profile <Icon name="arrow"/></Link>
      <button onClick={()=>setDialog('settings')}><Icon name="sliders"/>Settings</button></div>}
    {dialog==='settings' && <ProfileSettings close={()=>setDialog(null)}/>}
    {dialog==='admin' && <AdminPanel close={()=>setDialog(null)}/>}
    {user?.is_admin && <div className="moderation">
      {(side || own) && <button onClick={()=>setDialog('admin')}>admin · manage accounts <Icon name="arrow"/></button>}
      {!side && <button className="removeUser" onClick={()=>setDeleting(true)}>delete account</button>}
      {deleting && <DeleteAccount person={p} close={()=>setDeleting(false)}/>}
    </div>}
    {list && <Network key={list} handle={p.username} kind={list} close={()=>setList(null)}/>}
  </section>
}

function MyProfile(){
  const {user,signIn,changes}=useSession()
  const [expanded,setExpanded]=useState(false)
  const path=usePathname()
  useEffect(()=>setExpanded(false),[path])
  const profile=user && (changes[user.id]??user)
  return <aside className="left">
    <button className="profileToggle" aria-expanded={expanded} aria-controls="my-profile" onClick={()=>setExpanded(!expanded)}>
      <span><Icon name="sliders"/></span>My profile<Icon name="down"/>
    </button>
    <div id="my-profile" className={expanded?'expanded':''}>
      {profile?<ProfileCard profile={profile} side/>:<section className="panel guest">
        <h2>My profile</h2>
        <p>Sign in to write, comment and follow people.</p>
        <button className="primary" onClick={()=>signIn({kind:'login'})}>sign in</button>
        <button onClick={()=>signIn({kind:'signup'})}>sign up</button>
      </section>}
    </div>
  </aside>
}

function Writers(){
  const [people,setPeople]=useState<Person[]>([])
  const path=usePathname()
  useEffect(()=>{
    let here=true
    if(matchMedia('(min-width: 1100px)').matches)
      api<Person[]>('/writers').then(list=>{if(here)setPeople(list)}).catch(()=>setPeople([]))
    return ()=>{here=false}
  },[path])
  return <aside className="right">
    {people.length>0 && <section className="panel writers"><h2>recent writers</h2>
      {people.map(p=><div className="suggestion" key={p.id}>
        <Link href={'/u/'+p.username}><Portrait p={p}/><span>{p.display_name}<small>@{p.username}</small></span></Link>
        <Follow person={p}/>
      </div>)}
    </section>}
    <section className="panel explain"><h2>typed by hand</h2><p>Tap a score to see the rhythm, edits and pauses behind a post. Voice-assisted posts are marked separately.</p></section>
  </aside>
}

export function Columns({children}:{children:React.ReactNode}){
  const path=usePathname()
  if(path==='/write')return <main className="solo">{children}</main>
  if(path.startsWith('/u/'))return <main className="writerPage">{children}</main>
  return <div className="columns">
    <MyProfile/><main>{children}</main><Writers/>
  </div>
}

type Reply={display_name:string|null,id:string,body:string,user_id:string,username:string,created_at:string}
type Thread={comments:Reply[],next_cursor:string|null,total:number}
export function Comments({post,count,onCount,single}:{post:Post,count:number,onCount:(n:number)=>void,single:boolean}){
  const {user,signIn}=useSession()
  const [items,setItems]=useState<Reply[]>([])
  const [body,setBody]=useState('')
  const [cursor,setCursor]=useState<string|null>(null)
  const [loading,setLoading]=useState(true)
  const [saving,setSaving]=useState(false)
  const [problem,setProblem]=useState('')
  const [hint,setHint]=useState('')
  const [failed,setFailed]=useState(false)
  const textarea=useRef<HTMLTextAreaElement>(null)
  const endpoint='/posts/'+post.id+'/comments'
  const key='longhand:reply:'+post.id
  async function load(next:string|null){
    setProblem('');setFailed(false);setLoading(true)
    try{
      const data=await api<Thread>(endpoint+(next?'?cursor='+encodeURIComponent(next):''))
      setItems(prev=>next?[...prev,...data.comments]:data.comments)
      onCount(data.total);setCursor(data.next_cursor)
    }catch(e){setProblem((e as Error).message);setFailed(true)}
    finally{setLoading(false)}
  }
  useEffect(()=>{void load(null)},[endpoint])
  useEffect(()=>{
    if(!user)return
    try{setBody(sessionStorage.getItem(key+':'+user.id)??'')}catch{}
    if(single && location.hash==='#reply'){
      textarea.current?.focus()
      textarea.current?.scrollIntoView({block:'center'})
    }
  },[key,user,single])
  function login(){signIn({kind:'comment',id:post.id})}
  async function submit(e:FormEvent){
    e.preventDefault()
    if(!body.trim() || saving || loading || !user)return
    setSaving(true);setProblem('')
    try{
      const added=await api<Reply>(endpoint,'POST',{body:body.trim()})
      setItems(old=>[added,...old]);onCount(count+1);setBody('')
      try{sessionStorage.removeItem(key+':'+user.id)}catch{}
    }catch(e){
      if((e as {status:number}).status===401){
        try{sessionStorage.setItem(key+':'+user.id,body)}catch{}
        login()
      } else setProblem((e as Error).message)
    }finally{setSaving(false)}
  }
  async function remove(id:string){
    if(!window.confirm('delete this comment?'))return
    setSaving(true);setProblem('')
    try{
      await api(endpoint+'/'+id,'DELETE')
      setItems(old=>old.filter(c=>c.id!==id));onCount(Math.max(0,count-1))
    }catch(e){
      if((e as {status:number}).status===401)signIn({kind:'login'})
      else setProblem((e as Error).message)
    }
    finally{setSaving(false)}
  }
  const length=[...body].length
  function refuse(e:{preventDefault():void}){e.preventDefault();setHint('pasting is off here, just type it out')}
  return <section className="thread" aria-label="comments">
    {user?<form className="reply" onSubmit={submit}>
      <textarea id={single?'reply':undefined} ref={textarea} rows={2} aria-label="write a comment" placeholder="write a comment…"
        value={body} disabled={saving} onPaste={refuse} onDrop={refuse} onDragOver={e=>e.preventDefault()} onKeyDown={e=>{if(pasteShortcut(e))refuse(e)}}
        onChange={e=>{
          if(pasted(body,e.target.value,(e.nativeEvent as InputEvent).inputType)){refuse(e);return}
          setHint('')
          if([...e.target.value].length<=1000)setBody(e.target.value)
        }}/>
      {hint && <p role="status" className="muted">{hint}</p>}
      <div className="row"><small>{length} / 1000</small>
        <button className="primary" disabled={loading || saving || failed || !body.trim()}>post comment</button>
      </div>
    </form>:<button className="prompt" onClick={login}><Icon name="comment"/>sign in or sign up to comment</button>}
    {problem && <p role="alert">{problem}</p>}
    {!items.length && !loading && !failed && <p className="muted">no comments yet</p>}
    {items.map(c=><div key={c.id} className="response">
      <Link href={'/u/'+c.username}>{c.display_name} @{c.username}</Link>
      <time dateTime={c.created_at}>{new Date(c.created_at).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}</time>
      {(c.user_id===user?.id || user?.is_admin) && <button disabled={saving || loading} onClick={()=>remove(c.id)}>delete comment</button>}
      {c.user_id!==user?.id && <Report kind="comment" id={c.id}/>}
      <p dir="auto">{c.body}</p>
    </div>)}
    {loading && <p role="status">loading comments…</p>}
    {(cursor||failed) && <button disabled={loading || saving} onClick={()=>load(cursor)}>{failed?'try again':'older comments'}</button>}
  </section>
}
