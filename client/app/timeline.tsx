'use client'
import {TagLink} from './finder'
import {Report} from './safety'
import {Glyph} from './profile-art'
import {Comments,Follow,Initial} from './community'
import Link from 'next/link'
import {useState,useEffect,useLayoutEffect,useRef} from 'react'
import {arrived,keep,keepScroll,latest,note,restored} from './restore'
import {api,type Post,type Feed} from './model'
import {Icon,Modal,useSession} from './shell'

export function Time({date}:{date:string}){
  const [now,setNow]=useState<number>()
  useEffect(()=>{setNow(Date.now());const timer=setInterval(()=>setNow(Date.now()),60000);return ()=>clearInterval(timer)},[])
  const d=new Date(date)
  const mins=now?Math.max(0,Math.floor((now-d.getTime())/60000)):Infinity
  const text=mins<1?'just now':mins<60?mins+' min ago':mins<1440?Math.floor(mins/60)+' hr ago':
    d.toLocaleDateString('en-GB',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}).toLowerCase()
  return <time dateTime={date} title={now?d.toLocaleString():date}>{text}</time>
}
const parts=[
  ['editing','editing',25],['rhythm','rhythm',25],['sentences','sentence pauses',20],
  ['speed','typing speed',15],['session','session',15]
] as const

export function Story({post,single=false,onPin,onUnsave}:{post:Post,single?:boolean,onPin?:()=>void,onUnsave?:()=>void}){
  const {user,signIn}=useSession()
  const setComments=(n:number)=>{setCommentCount(n);note(post.id,{comment_count:n})}
  const [open,setOpen]=useState(single)
  const [comments,setCommentCount]=useState(post.comment_count)
  const [saved,setSaved]=useState(post.bookmarked)
  const [liked,setLiked]=useState(post.liked_by_me)
  const [count,setCount]=useState(post.like_count)
  const [busy,setBusy]=useState(false)
  const [detail,setDetail]=useState(single)
  const [copied,setCopied]=useState(false)
  const [confirm,setConfirm]=useState(false)
  const [error,setError]=useState('')
  const canDelete=user?.is_admin || user?.id===post.user_id
  const path='/post/'+post.id
  const full=[...post.body]
  const preview=!single && full.length>600
  async function like(){
    if(!user){signIn({kind:'like',id:post.id});return}
    setBusy(true);setError('')
    try{
      const r=await api<Pick<Post,'like_count'|'liked_by_me'>>('/posts/'+post.id+'/like',liked?'DELETE':'POST')
      setCount(r.like_count);setLiked(r.liked_by_me);note(post.id,r)
    } catch(e) {
      if((e as {status:number}).status===401)signIn(liked?{kind:'login'}:{kind:'like',id:post.id})
      else setError((e as Error).message)
    } finally{setBusy(false)}
  }
  async function change(action:'pin'|'bookmark'){
    if(!user){signIn({kind:'bookmark',id:post.id});return}
    setBusy(true);setError('')
    try{
      const remove=action==='pin'?!!post.pinned_at:saved
      await api('/posts/'+post.id+'/'+action,remove?'DELETE':'POST')
      if(action==='pin')onPin?.()
      else{setSaved(!remove);note(post.id,{bookmarked:!remove});if(remove)onUnsave?.()}
    }catch(e){
      if((e as {status:number}).status===401)signIn(action==='bookmark' && !saved?{kind:'bookmark',id:post.id}:{kind:'login'})
      else setError((e as Error).message)
    }
    finally{setBusy(false)}
  }
  async function copy(){
    const address=location.origin+path
    try{await navigator.clipboard.writeText(address);setCopied(true);setTimeout(()=>setCopied(false),2000)}
    catch{window.prompt('copy this link',address)}
  }
  async function remove(){
    setBusy(true)
    try{await api('/posts/'+post.id,'DELETE');single?location.assign('/'):location.reload()}
    catch(e){
      setConfirm(false);setBusy(false)
      if((e as {status:number}).status===401)signIn({kind:'login'})
      else setError((e as Error).message)
    }
  }
  return <article>
    {onPin && post.pinned_at && <div className="pinned"><Glyph name="pin" fill/>Pinned</div>}
    <div className="row byline">
      <Link className="author" href={'/u/'+post.username}><Initial name={post.display_name||post.username} id={post.user_id} version={post.avatar_version}/>
        <span>{post.display_name}<small>@{post.username}</small></span></Link>
      <Link aria-label="open post" href={path}><Time date={post.created_at}/></Link>
      <Follow person={{id:post.user_id,username:post.username,followed_by_me:post.followed_by_me}}/>
    </div>
    <div  className="body" dir="auto">{single?post.body:<Link href={path}>{preview?full.slice(0,600).join('')+'…':post.body}{preview && <span className="more"> read more</span>}</Link>}</div>
    <TagLink tag={post.tag}/>
    <div className="actions">
      <button onClick={like} disabled={busy} aria-pressed={liked}><Icon name="heart"/>{liked?'liked':'like'} ({count})</button>
      <button className="commentButton" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><Icon name="comment"/>comments ({comments})</button>
      <button className={copied?"copied":undefined} onClick={copy} aria-label={copied?"copied":"copy link"}><Icon name="link"/><span>{copied?'copied!':'copy link'}</span></button>
      <button className="bookmark" aria-label={saved?'Remove from saved':'Save post'} title={saved?'Remove from saved':'Save post'}
        aria-pressed={saved} onClick={()=>change('bookmark')} disabled={busy}><Glyph name="saved" fill={saved}/><span>{saved?'Saved':'Save'}</span></button>
      <button className="score" aria-expanded={detail} onClick={()=>setDetail(!detail)}>typed by hand: {post.score}<Icon name="down"/></button>
    </div>
    {(post.used_voice || canDelete || single) && <div className="row note">
      {post.used_voice && <small><Icon name="mic"/> voice assisted</small>}
      {onPin && user?.id===post.user_id && <button className="pinButton" disabled={busy} onClick={()=>change('pin')}>
        <Glyph name="pin"/>{post.pinned_at?'Unpin':'Pin to profile'}
      </button>}
      {canDelete && <button onClick={()=>setConfirm(true)}>delete</button>}
      {single && user?.id!==post.user_id && <Report kind="post" id={post.id}/>}
    </div>}
    {detail && <div className="breakdown">
      {parts.map(([key,label,max])=><div className="row" key={key}><span>{label}</span><span>{+post.score_breakdown[key].toFixed(1)} / {max}</span></div>)}
      <p>Typing patterns are a signal, never proof.{post.used_voice?' Dictated text adds no keystrokes.':''}</p>
    </div>}
    {error && <p role="alert">{error}</p>}
    {open && <Comments post={post} single={single} count={comments} onCount={setComments}/>}
    {confirm && <Modal title="delete this post?" close={()=>setConfirm(false)}>
      <p>This will remove the post from the feed and @{post.username}'s profile. You can’t undo this.</p>
      <div className="row"><button onClick={()=>setConfirm(false)}>cancel</button><button disabled={busy} className="primary" onClick={remove}>delete post</button></div>
    </Modal>}
  </article>
}

export function Timeline({initial,endpoint,filtered}:{initial:Feed,endpoint:string,filtered:boolean}){
  const {explain}=useSession()
  // Choosing Home or the current tab again delivers a new first page.
  const [shown,setShown]=useState(initial)
  const [start]=useState(()=>restored<Pick<Feed,'posts'|'next_cursor'>>(endpoint))
  const [posts,setPosts]=useState(()=>start?latest(start.value.posts):initial.posts)
  const [cursor,setCursor]=useState(start?start.value.next_cursor:initial.next_cursor)
  useEffect(()=>{keep(endpoint,{posts,next_cursor:cursor})},[endpoint,posts,cursor])
  const opened=useRef(initial)
  useEffect(()=>{if(!start || opened.current!==initial)arrived(initial.posts)},[initial,start])
  useLayoutEffect(()=>{
    if(start)window.scrollTo(0,start.y)
    return keepScroll(endpoint,start?.y)
  },[endpoint,start])
  const [loading,setLoading]=useState(false)
  const [error,setError]=useState('')
  if(shown!==initial){setShown(initial);setPosts(initial.posts);setCursor(initial.next_cursor);setError('')}
  async function load(){
    setLoading(true);setError('')
    try{
      const page=await api<Feed>(endpoint+'&cursor='+encodeURIComponent(cursor!))
      arrived(page.posts)
      setPosts(prev=>[...prev,...page.posts.filter(p=>!prev.some(old=>p.id===old.id))])
      setCursor(page.next_cursor)
    }catch(e){setError((e as Error).message)}
    finally{setLoading(false)}
  }
  return <>
    {posts.map(post=><Story key={post.id} post={post}/>)}
    {error && <p role="alert">{error}</p>}
    <footer>{cursor?<button onClick={load} disabled={loading}>{loading?'loading…':'load more'}<Icon name="down"/></button>:
      posts.length?'you’ve reached the end':filtered?(initial.sort==='following'?'No matches from people you follow. Try Latest.':'No experiences match. Try another word or type.'):initial.sort==='following'?'Follow writers to see their posts here.':'nothing here yet'}
      <button className="aboutSmall" onClick={explain}>how it works</button></footer>
  </>
}
