'use client'
import Link from 'next/link'
import {useEffect,useRef,useState} from 'react'
import {Initial} from './community'
import {NoFace,nameless} from './anonymous'
import {kinds} from './kinds'
import {api,type Post,type Related} from './model'
import {note} from './restore'
import {Icon,useSession} from './shell'

const asked=(id:string)=>'longhand:invited:'+id
/** Set when a guest signs in to react, so the invitation still follows once the page is back. */
export const inviteAfterSignIn=(id:string)=>{try{sessionStorage.setItem('longhand:invite',id)}catch{}}
export function invitedNow(id:string){
  try{
    if(sessionStorage.getItem('longhand:invite')!==id)return false
    sessionStorage.removeItem('longhand:invite');return true
  }catch{return false}
}
const mayInvite=(id:string)=>{try{return !sessionStorage.getItem(asked(id))}catch{return true}}

type State=Pick<Post,'been_count'|'been_by_me'>
/** "I've been there". The page changes at once and goes back if the server says no. */
export function useBeen(post:Post,failed:(e:Error)=>void){
  const [state,setState]=useState<State>({been_count:post.been_count,been_by_me:post.been_by_me})
  const [invite,setInvite]=useState(false)
  // What the server last said, what the reader wants now, and whether a request is on its way.
  const known=useRef(state),want=useRef(post.been_by_me),running=useRef(false)
  function reset(p:Post){
    if(running.current)return
    known.current={been_count:p.been_count,been_by_me:p.been_by_me};want.current=p.been_by_me;setState(known.current)
  }
  async function toggle(){
    want.current=!want.current
    const base=known.current
    setState({been_by_me:want.current,been_count:Math.max(0,base.been_count+Number(want.current)-Number(base.been_by_me))})
    if(!want.current)setInvite(false)
    // Quick clicks only change what is wanted. One request at a time brings the server there.
    if(running.current)return
    running.current=true
    try{
      while(want.current!==known.current.been_by_me)
        known.current=await api<State>('/posts/'+post.id+'/been',want.current?'POST':'DELETE')
      setState(known.current);note(post.id,known.current)
      if(known.current.been_by_me && mayInvite(post.id))setInvite(true)
    }catch(e){
      want.current=known.current.been_by_me;setState(known.current);failed(e as Error)
    }finally{running.current=false}
  }
  function later(){try{sessionStorage.setItem(asked(post.id),'1')}catch{};setInvite(false)}
  return {...state,toggle,reset,invite,ask:()=>setInvite(true),later}
}
export function Invitation({id,later}:{id:string,later:()=>void}){
  return <aside className="invitation" role="status">
    <p><b>You’ve been there too?</b> Someone might benefit from hearing your experience.</p>
    <div><button className="primary" onClick={()=>location.assign('/write?from='+id)}><Icon name="write"/>Share my experience</button>
      <button onClick={later}>Maybe later</button></div>
  </aside>
}

export function TellYours(){
  const {user,signIn}=useSession()
  return <button onClick={()=>user?location.assign('/write'):signIn({kind:'write'})}>Tell your story</button>
}

/** Says which story this one answers. */
export function AnswerTo({related:r}:{related?:Post['related']}){
  if(!r)return null
  return <p className="answerTo"><Icon name="been"/>{r.unavailable?'Connected to a story that isn’t available any more':
    <span>Been there too: <Link href={'/post/'+r.id}>{r.is_anonymous?'an anonymous story':(r.display_name||'@'+r.username)+'’s story'}</Link></span>}</p>
}
/** When the server could not get them in time. Without an answer now, there is simply no list. */
export function RelatedLater({id}:{id:string}){
  const [found,setFound]=useState<Related>()
  useEffect(()=>{let here=true;api<Related>('/posts/'+id+'/related').then(r=>{if(here)setFound(r)},()=>{});return ()=>{here=false}},[id])
  return found?<RelatedStories id={id} initial={found}/>:null
}
export function RelatedStories({id,initial}:{id:string,initial:Related}){
  const [stories,setStories]=useState(initial.stories)
  const [cursor,setCursor]=useState(initial.next_cursor)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  if(!stories.length)return null
  async function load(){
    setBusy(true);setError('')
    try{
      const page=await api<Related>('/posts/'+id+'/related?cursor='+encodeURIComponent(cursor!))
      setStories(old=>[...old,...page.stories.filter(s=>!old.some(x=>x.id===s.id))]);setCursor(page.next_cursor)
    }catch(e){setError((e as Error).message)}
    finally{setBusy(false)}
  }
  return <section className="panel relatedStories" aria-labelledby="related-title">
    <h2 id="related-title">Related experiences</h2>
    <p>{initial.total===1?'One person has':initial.total+' stories from people who have'} been there too{initial.total===1?' and wrote about it.':'.'}</p>
    {stories.map(s=><Link key={s.id} className="relatedStory" href={'/post/'+s.id}>
      <span className="who">{s.username && s.user_id?<><Initial name={s.display_name||s.username} id={s.user_id} version={s.avatar_version}/><b dir="auto">{s.display_name||'@'+s.username}</b></>:<><NoFace/><b>{nameless}</b></>}
        {s.is_mine && <small>your story</small>}{s.experience_type && <i className="kind">{kinds[s.experience_type]}</i>}</span>
      <span className="opening" dir="auto">{s.excerpt}</span></Link>)}
    {error && <p role="alert">{error}</p>}
    {cursor && <button disabled={busy} onClick={load}>{busy?'loading…':'load more'}<Icon name="down"/></button>}
  </section>
}
