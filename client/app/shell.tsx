'use client'
import Link,{useLinkStatus} from 'next/link'
import {usePathname,useRouter} from 'next/navigation'
import {createContext,useContext,useRef,useState,useEffect,useLayoutEffect,useCallback} from 'react'
import {actAs,api,type User,type Profile} from './model'
import {Columns,Initial} from './community'
import {PolicyLinks} from './policy-links'
import {AccountForm} from './account-form'
import {AdminPanel} from './admin'
import {Pen} from './pen'
import {inviteAfterSignIn} from './connected'
import {cameFromFeed,followed,visit} from './restore'

type Action={kind:'appreciate',id:string}|{kind:'write'|'login'|'signup'}|{kind:'like'|'bookmark'|'been',id:string}|{kind:'resume',id:string,switched?:boolean}|{kind:'comment',id:string,reply?:string}|{kind:'follow',username:string,remove:boolean}
type SessionValue={
  user:Profile|null,policies:boolean,signIn:(action:Action)=>void,explain:()=>void,refreshNotices:(seen?:string)=>void,
  changes:Record<string,Profile>,update:(profile:Profile,followChanged?:boolean)=>void
}
const Session=createContext<SessionValue>({user:null,policies:false,signIn:()=>{},explain:()=>{},refreshNotices:()=>{},changes:{},update:()=>{}})
export const useSession=()=>useContext(Session)

export function Icon({name}:{name:'heart'|'link'|'write'|'down'|'mic'|'arrow'|'back'|'close'|'stop'|'comment'|'sliders'|'home'|'bell'|'more'|'been'}){
  const paths={
    more:'M5 12h.01M12 12h.01M19 12h.01',
    been:'M11 17l2 2a1 1 0 1 0 3-3M14 14l2.5 2.5a1 1 0 1 0 3-3l-3.9-3.9a3 3 0 0 0-4.2 0l-.9.9a1 1 0 1 1-3-3l2.8-2.8a5.8 5.8 0 0 1 7.1-.9l.5.3a2 2 0 0 0 1.4.2L21 4M21 3l1 11h-2M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3M3 4h8',
    comment:'M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9l-6 4v-4H3V6a2 2 0 0 1 2-2Z',
    sliders:'M3 6h3m4 0h11M3 12h11m4 0h3M3 18h5m4 0h9M6 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M14 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M8 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
    bell:'M6 10a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 16 6 10M10 21h4',
    home:'M3 10 12 3l9 7v11h-7v-7h-4v7H3Z',
    heart:'M20.7 5.9a5.5 5.5 0 0 0-7.8 0L12 7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 22l8.7-8.3a5.5 5.5 0 0 0 0-7.8Z',
    link:'M10 13.9a4.9 4.9 0 0 0 7.3.3l3.1-3.1a5 5 0 0 0-7.1-7.1l-1.7 1.7 M14 10.1a4.9 4.9 0 0 0-7.3-.3l-3.1 3.1a5 5 0 0 0 7.1 7.1l1.7-1.7',
    write:'m15 5 4 4M3 21l5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L4 16z',
    down:'m6 9 6 6 6-6',arrow:'M5 19 19 5M6 5h13v13',back:'M20 12H4m7-7-7 7 7 7',
    close:'M5 5l14 14M19 5 5 19',stop:'M5 5h14v14H5z',
    mic:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 10v2a7 7 0 0 0 14 0v-2M12 19v3'
  }
  return <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round"><path d={paths[name]}/></svg>
}

// Shows that a click was received while the next page is on its way.
function Going(){
  const {pending}=useLinkStatus()
  return <span className="going" aria-hidden="true" data-loading={pending||undefined}/>
}
function Logo(){
  return <Link className="logo" href="/" aria-label="Scarr home">Scarr<Pen className="nib"/></Link>
}
export function Back(){
  const router=useRouter()
  return <Link className="back" href="/" onClick={e=>{
    // Step back so the feed keeps its loaded posts and position.
    if(!cameFromFeed() || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)return
    e.preventDefault();router.back()
  }}><Icon name="back"/>back to feed</Link>
}
export function Write(){
  const {user,signIn}=useSession()
  return <button className="primary" onClick={()=>user?location.assign('/write'):signIn({kind:'write'})}><Icon name="write"/>write something</button>
}
/** Starts the whole page again when it was made for someone else than the header says. */
export function SameMember({id,children}:{id?:string,children:React.ReactNode}){
  const {user}=useSession(),other=user?.id!==id
  useEffect(()=>{if(other)location.reload()},[other])
  return other?null:children
}
export function Shell({initial,policies=false,children}:{initial:Profile|null,policies?:boolean,children:React.ReactNode}){
  const path=usePathname()
  // Runs before any effect of the page, so its first request already carries the member.
  useLayoutEffect(()=>actAs(initial?.id),[initial?.id])
  useEffect(()=>visit(path),[path])
  const [unread,setUnread]=useState(0)
  const asked=useRef(0)
  // What was read last, until the server knows it too.
  const read=useRef<{member:string,at:string}|null>(null)
  const refreshNotices=useCallback((seen?:string)=>{
    if(!initial?.id)return
    if(seen)read.current={member:initial.id,at:seen}
    // Only the newest answer counts. A failed check keeps the last number.
    const id=++asked.current
    void (async()=>{
      const last=read.current
      if(last?.member===initial.id){
        // If this fails, the number stays honest and the next check tries again.
        await api('/me/notifications/seen','POST',{as_of:last.at}).then(()=>{if(read.current===last)read.current=null},()=>{})
      }
      const r=await api<{unread:number}>('/me/notifications/unread')
      if(id===asked.current)setUnread(r.unread)
    })().catch(()=>{})
  },[initial?.id])
  useEffect(()=>{
    refreshNotices()
    const check=()=>{if(!document.hidden)refreshNotices()}
    const timer=setInterval(check,60000)
    document.addEventListener('visibilitychange',check)
    window.addEventListener('online',check)
    return ()=>{clearInterval(timer);window.removeEventListener('online',check);document.removeEventListener('visibilitychange',check)}
  },[refreshNotices,path])
  const [changes,setChanges]=useState<Record<string,Profile>>({})
  function update(person:Profile,followChanged=false){
    if(followChanged)followed(person.id,person.followed_by_me)
    setChanges(old=>{
      const next={...old,[person.id]:person}
      if(followChanged && initial && initial.id!==person.id){
        const own=old[initial.id]??initial
        next[own.id]={...own,following_count:Math.max(0,own.following_count+(person.followed_by_me?1:-1))}
      }
      return next
    })
    // Resync the current account with the server after concurrent changes.
    api<{user:Profile|null}>('/auth/me').then(({user})=>{
      if(user)setChanges(old=>({...old,[user.id]:user}))
    }).catch(()=>{})
  }
  const [action,setAction]=useState<Action|null>(null)
  const [info,setInfo]=useState(false)
  const [admin,setAdmin]=useState(false)
  const [error,setError]=useState('')
  async function logout(){
    try {await api('/auth/logout','POST');location.assign('/')}
    catch{setError('couldn’t log out. try again.')}
  }
  return <Session.Provider value={{user:initial,policies,signIn:setAction,explain:()=>setInfo(true),refreshNotices,changes,update}}>
    <header><nav><Logo/>
      <div className="links">
        <Link className="home" href="/"><Icon name="home"/>home</Link>
        <button className="about" onClick={()=>setInfo(true)}>how it works</button>
        {initial?.is_admin && <button className="adminOpen" onClick={()=>setAdmin(true)}>admin</button>}
        {initial?<><Link className="bell" href="/notifications" title="Notifications" aria-current={path==='/notifications'?'page':undefined}
            aria-label={'notifications'+(unread?', '+unread+' new':'')}><Icon name="bell"/>{unread>0 && <b aria-hidden="true">{unread>99?'99+':unread}</b>}<Going/></Link>
          <button onClick={logout}>log out</button>
          <Link className="account" aria-label="my profile" href={'/u/'+initial.username}><Initial name={initial.display_name||initial.username} id={initial.id} version={initial.avatar_version}/><Going/></Link></>:
          <><button className="login" onClick={()=>setAction({kind:'login'})}>sign in</button>
            <button className="primary signup" onClick={()=>setAction({kind:'signup'})}>sign up</button></>}
      </div></nav></header>
    <Columns>{error && <p role="alert">{error}</p>}{children}</Columns>
    {initial?.needs_username && <AccountForm signup setup={initial} resume={false} hint="" close={logout}
      complete={async person=>location.replace('/u/'+person.username)}/>}
    {action && <Auth action={action} close={()=>setAction(null)}/>}
    {admin && <AdminPanel close={()=>setAdmin(false)}/>}
    {info && <Modal title="how it works" close={()=>setInfo(false)}>
      <p>Share something you lived through, in 80 to 5,000 characters. Everyone can read it. You can edit it for 30 minutes after publishing and delete it at any time.</p>
      <p>Type it out or use the mic. We record timings and key categories like corrections, never the letters in the typing log. For speech we record how long you paused and how many words followed, never the audio. The post itself is public. Drafts are private and saved to your account.</p>
      <p>For you prioritizes recent posts by writers you follow. Appreciations help writers reach new readers. You can appreciate each writer once and undo it on their profile. Following only shows writers you follow.</p>
      <p>“I’ve been there” tells a writer they’re not alone. They see how many people said it, never who. If you want, you can answer with your own story, and the two link to each other.</p>
      <p>You can post a story anonymously. Then nobody sees your name on it or on your replies to it, and only you find it on your profile. You can’t add your name later. Administrators can look up the writer for a safety reason, and each time is recorded. If you allow it, Scarr may also share a story in other apps. That’s off unless you tick it.</p>
      <p>Your posts get a private score out of 5 for how naturally they were typed or spoken. Only you see it. Writing without corrections costs nothing, and very short posts may not get one. It’s a signal from timing alone. It can’t tell whether AI was used, who wrote a story or whether it’s true.</p>
      <PolicyLinks newTab/>
    </Modal>}
  </Session.Provider>
}

export function Modal({title,close,children,keepOpen=false}:{title:string,close?:()=>void,children:React.ReactNode,keepOpen?:boolean}){
  const ref=useRef<HTMLDialogElement>(null)
  const pressed=useRef(false)
  useEffect(()=>{
    const dialog=ref.current!
    dialog.showModal()
    dialog.querySelector<HTMLInputElement>('input:not([type=file])')?.focus()
    return ()=>dialog.close()
  },[])
  return <dialog ref={ref} aria-labelledby="dialog-title" onCancel={e=>{
      // A file picker's cancel event bubbles here too. Only react to the dialog's own.
      if(e.target!==ref.current)return
      e.preventDefault();close?.()
    }}
    onClose={e=>{
      // Browsers force a dialog shut on a repeated Escape, even when cancel is prevented.
      // Reopen it so only our own state decides when it goes away.
      if(e.target!==ref.current || ref.current.open)return
      ref.current.showModal();close?.()
    }}
    onPointerDown={e=>{pressed.current=e.target===ref.current}}
    onClick={e=>{if(!keepOpen && e.target===ref.current && pressed.current)close?.()}}>
    <section><div className="row"><h2 id="dialog-title">{title}</h2>
      {close && <button aria-label="close" onClick={close}><Icon name="close"/></button>}</div>{children}</section>
  </dialog>
}

export function Auth({action,close}:{action:Action,close:()=>void}){
  async function complete(user:User){
    if(action.kind==='resume' && action.id!==user.id){
      await api('/auth/logout','POST')
      throw Error('sign in with the account that started this draft')
    }
    // Only now does this tab belong to them. A refused account must not take over the draft.
    actAs(user.id)
      try{
        if(action.kind==='appreciate' && action.id!==user.id)await api('/accounts/'+action.id+'/appreciation','POST')
        if(action.kind==='bookmark')await api('/posts/'+action.id+'/bookmark','POST')
        if(action.kind==='like')await api('/posts/'+action.id+'/like','POST')
        if(action.kind==='been'){await api('/posts/'+action.id+'/been','POST');inviteAfterSignIn(action.id)}
        if(action.kind==='follow' && action.username!==user.username)await api('/users/'+action.username+'/follow',action.remove?'DELETE':'POST')
      }catch(e){
        // They are signed in. If the post or writer is gone, trying again can never work.
        if(![400,404].includes((e as {status?:number}).status??0))throw e
      }
      if(action.kind==='comment'){
        const url='/post/'+action.id+(action.reply?'#comment-'+action.reply:'#reply')
        if(action.reply)try{sessionStorage.setItem('longhand:answer',action.reply)}catch{}
        if(location.pathname==='/post/'+action.id){
          history.replaceState(history.state,'',url)
          location.reload()
        }else location.assign(url)
        return
      }
      if(action.kind==='write')location.assign('/write')
      else location.reload()
  }
  const hint=action.kind==='bookmark'?'to save this post privately':action.kind==='appreciate'?'to appreciate this writer':action.kind==='comment'?(action.reply?'to reply':'to write a comment'):action.kind==='follow'?(action.remove?'to unfollow @':'to follow @')+action.username:
    action.kind==='like'?'to like this post':action.kind==='been'?'to say you’ve been there':action.kind==='resume'?(action.switched?'a different account is signed in now. sign in with the account that wrote this to go on.':'your session expired. sign in to keep writing.'):action.kind==='write'?'to write something':''
  return <AccountForm signup={action.kind==='signup'} resume={action.kind==='resume'} hint={hint} complete={complete} close={close}/>
}
