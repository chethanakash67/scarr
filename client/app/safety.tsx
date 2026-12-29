'use client'
import Link from 'next/link'
import {useEffect,useRef,useState,type FormEvent} from 'react'
import {api,type Profile,type Settings,type User} from './model'
import {Initial} from './community'
import {Menu} from './menu'
import {Decide,suspendAccount,type Decision} from './moderation'
import {Modal,useSession} from './shell'

export const reasons:Record<string,string>={
  spam:'Spam',harassment:'Harassment or bullying',hate:'Hate or abusive content',impersonation:'Impersonation',
  misleading:'Misleading content',privacy:'Privacy violation',inappropriate:'Inappropriate content',other:'Other',
  // Offered before. Older reports still have these.
  sexual:'Sexual content',danger:'Violence, self-harm or danger',copied:'Copied or AI-written'
}
const offered=['spam','harassment','hate','impersonation','misleading','privacy','inappropriate','other']
type Kind='post'|'comment'|'member'
const names:Record<Kind,string>={post:'story',comment:'comment',member:'user'}
export function Report({kind,id,label='report'}:{kind:Kind,id:string,label?:string}){
  const {user,signIn}=useSession()
  const [open,setOpen]=useState(false)
  return <>
    <button type="button" className="report" aria-label={'report this '+names[kind]} onClick={()=>user?setOpen(true):signIn({kind:'login'})}>{label}</button>
    {open && <ReportDialog kind={kind} id={id} close={()=>setOpen(false)}/>}
  </>
}
export function ReportDialog({kind,id,close}:{kind:Kind,id:string,close:()=>void}){
  const {signIn}=useSession()
  const [sent,setSent]=useState(false)
  const [already,setAlready]=useState<{reason:string,details:string}|null>(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function send(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    const form=new FormData(e.currentTarget)
    setBusy(true);setError('')
    try{
      const result=await api<{already:{reason:string,details:string}}|undefined>('/reports','POST',{kind,id,reason:form.get('reason'),details:form.get('details')})
      setAlready(result?.already??null);setSent(true)
    }catch(e){
      if((e as {status:number}).status===401){close();signIn({kind:'login'})}
      else setError((e as Error).message)
    }finally{setBusy(false)}
  }
  return <Modal title={already?'Already reported':sent?'Report sent':'Report this '+names[kind]} close={()=>{if(!busy)close()}}>
      {already?<div role="status"><p>You already reported this {names[kind]}, and an administrator hasn’t handled it yet. This new report was not added.</p>
        <p>They have your first one: <b>{reasons[already.reason]??already.reason}</b>{already.details && <>, “{already.details}”</>}.</p>
        <p>You can report it again once that one has been handled.</p></div>:sent?<p role="status">Thank you. An administrator will look at it. The person isn’t told who reported them.</p>:
      <form className="editProfile" onSubmit={send}>
        <label>What’s wrong?<select name="reason" required defaultValue="">
          <option value="" disabled>Choose a reason</option>
          {offered.map(key=><option key={key} value={key}>{reasons[key]}</option>)}
        </select></label>
        <label>Anything to add? (optional)<textarea name="details" rows={3} maxLength={500}/></label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy?'Sending…':'Send report'}</button>
      </form>}
    </Modal>
}

export function Unblock({person,done}:{person:User,done:()=>void}){
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function undo(){
    setBusy(true);setError('')
    try{await api('/accounts/'+person.id+'/block','DELETE');done()}
    catch(e){setError((e as Error).message);setBusy(false)}
  }
  return <><button disabled={busy} aria-label={'Unblock @'+person.username} onClick={undo}>Unblock</button>
    {error && <small role="alert">{error}</small>}</>
}
/** The three dots on someone else's profile. */
export function MemberMenu({person:p,remove}:{person:Profile,remove:()=>void}){
  const {user,signIn}=useSession()
  const [asking,setAsking]=useState(false)
  const [reporting,setReporting]=useState(false)
  const [decision,setDecision]=useState<Decision|null>(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function block(){
    setBusy(true);setError('')
    try{await api('/accounts/'+p.id+'/block','POST');location.reload()}
    catch(e){
      setBusy(false)
      if((e as {status:number}).status===401){setAsking(false);signIn({kind:'login'})}
      else setError((e as Error).message)
    }
  }
  return <>
    <Menu label={'More options for @'+p.username} items={[
      {label:'Report user',onSelect:()=>user?setReporting(true):signIn({kind:'login'})},
      !user?.is_admin && !p.blocked_by_me && {label:'Block user',danger:true,onSelect:()=>user?setAsking(true):signIn({kind:'login'})},
      user?.is_admin && {label:'Suspend account',danger:true,onSelect:()=>setDecision(suspendAccount(p.id,p.username))},
      user?.is_admin && {label:'Delete account',danger:true,onSelect:remove}
    ]}/>
    {reporting && <ReportDialog kind="member" id={p.id} close={()=>setReporting(false)}/>}
    {decision && <Decide decision={decision} close={()=>setDecision(null)} done={()=>setDecision(null)}/>}
    {asking && <Modal title={'Block @'+p.username+'?'} close={()=>{if(!busy)setAsking(false)}}>
      <p>You won’t see each other’s stories, comments or profiles while signed in, and neither of you can reply, react or follow. Any follows between you end. They aren’t told. Your public stories can still be read by anyone who is signed out. You can undo this in Settings → Blocked accounts.</p>
      {error && <p role="alert">{error}</p>}
      <div className="row"><button disabled={busy} onClick={()=>setAsking(false)}>cancel</button><button className="primary" disabled={busy} onClick={block}>Block</button></div>
    </Modal>}
  </>
}

export function BlockedPeople({onBack}:{onBack:()=>void}){
  const [people,setPeople]=useState<User[]|null>(null)
  const [error,setError]=useState('')
  useEffect(()=>{api<{people:User[]}>('/me/blocks').then(r=>setPeople(r.people)).catch(e=>setError(e.message))},[])
  return <div className="settingsView">
    {people?.map(p=><div className="blockedRow" key={p.id}>
      <Link href={'/u/'+p.username}><Initial name={p.display_name||p.username} id={p.id} version={p.avatar_version}/>
        <span>{p.display_name}<small>@{p.username}</small></span></Link>
      <Unblock person={p} done={()=>setPeople(list=>list!.filter(x=>x.id!==p.id))}/>
    </div>)}
    {people?.length===0 && <p>You haven’t blocked anyone. You can block someone from their profile.</p>}
    {!people && !error && <p role="status">Loading…</p>}
    {error && <p role="alert">{error}</p>}
    <button onClick={onBack}>Back to settings</button>
  </div>
}

export function DownloadData(){
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function download(){
    setBusy(true);setError('')
    try{
      const data=await api<unknown>('/me/export')
      const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
      const link=document.createElement('a')
      link.href=url;link.download='scarr-my-data.json'
      document.body.append(link);link.click();link.remove()
      setTimeout(()=>URL.revokeObjectURL(url),10000)
    }catch(e){setError((e as Error).message)}
    finally{setBusy(false)}
  }
  return <><button type="button" disabled={busy} onClick={download}>{busy?'Preparing…':'Download my data'}</button>
    {error && <p role="alert">{error}</p>}</>
}

export function LeaveScarr({account,onBack}:{account:Settings,onBack:()=>void}){
  const {user}=useSession()
  const [typed,setTyped]=useState('')
  const [password,setPassword]=useState('')
  const [sent,setSent]=useState('')
  const [code,setCode]=useState('')
  const [sure,setSure]=useState(false)
  const [when,setWhen]=useState<'later'|'now'>('later')
  const [until,setUntil]=useState('')
  // Signed out already, so however this closes, the page starts again as a guest.
  const gone=useRef(false)
  useEffect(()=>()=>{if(gone.current)location.replace('/')},[])
  // The settings before this may have been scrolled down. The choice comes first.
  const top=useRef<HTMLFormElement>(null)
  useEffect(()=>{top.current?.closest('dialog')?.scrollTo(0,0)},[])
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [note,setNote]=useState('')
  async function mail(){
    setBusy(true);setError('');setNote('')
    try{
      const r=await api<{challenge_id:string}>('/me/delete/code','POST')
      setSent(r.challenge_id);setNote('We sent a code to '+account.email+'.')
    }catch(e){setError((e as Error).message)}
    finally{setBusy(false)}
  }
  const ready=sure && typed.trim().toLowerCase()===user?.username && (account.password_set?!!password:!!sent && /^\d{6}$/.test(code))
  async function leave(e:FormEvent){
    e.preventDefault()
    if(busy || !ready || !user)return
    setBusy(true);setError('')
    try{
      const r=await api<{until:string}|undefined>('/me','DELETE',{when,username:typed,...(account.password_set?{password}:{challenge_id:sent,code})})
      if(r?.until){gone.current=true;setUntil(new Date(r.until).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'}));return}
      try{for(const name of ['v1','published','ended','ticks','told'])localStorage.removeItem('longhand:'+name+':'+user.id);sessionStorage.clear()}catch{}
      location.replace('/')
    }catch(e){
      // The first try went through and only its answer was lost.
      if((e as {status?:number}).status===401){location.replace('/');return}
      setError((e as Error).message);setBusy(false)}
  }
  if(until)return <div className="settingsView" role="status"><p><b>Your account will be deleted on {until}.</b></p>
    <p>You’re signed out, and your profile, stories and comments are hidden from everyone now. Changed your mind? Sign in before that day and choose “Keep my account”.</p>
    <button className="primary" onClick={()=>location.replace('/')}>OK</button></div>
  return <form ref={top} className="editProfile settingsView" onSubmit={leave}>
    <fieldset className="leaveWhen"><legend>When should we delete it?</legend>
      {([['later','In 30 days','Everything is hidden straight away. Sign in within 30 days to get it all back.'],['now','Right now','Everything is deleted at once. Nobody can bring it back, not even us.']] as const).map(([key,name,text])=>
        <label key={key}><input type="radio" name="when" checked={when===key} disabled={busy} onChange={()=>{setWhen(key);setSure(false)}}/><span><b>{name}</b>{key==='later' && <em>recommended</em>}<small>{text}</small></span></label>)}
    </fieldset>
    <p>{when==='now'?<b>This can’t be undone.</b>:<b>After 30 days, this can’t be undone.</b>} It permanently deletes:</p>
    <ul><li>your profile, photo and cover</li><li>every story, comment and draft you wrote, also anonymous ones</li><li>your likes, “I’ve been there” reactions, saved stories, follows and blocks</li><li>your sign-in methods, on every device</li></ul>
    <p>What other people wrote stays, including their replies to you and stories connected to yours. Download your data first if you want a copy.</p>
    <DownloadData/>
    <label>Type <b>{user?.username}</b> to confirm<input autoComplete="off" autoCapitalize="none" required value={typed} onChange={e=>setTyped(e.target.value)}/></label>
    {account.password_set && <label>Your password<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></label>}
    {!account.password_set && <><p>You sign in with Google, so confirm with a code sent to {account.email}.</p>
      <button type="button" disabled={busy} onClick={mail}>{sent?'Send a new code':'Email me a code'}</button>
      {sent && <label>Code<input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,''))}/></label>}</>}
    <label className="check"><input type="checkbox" checked={sure} onChange={e=>setSure(e.target.checked)}/>{when==='now'?'I understand this permanently deletes my account':'I understand my account is hidden now and deleted in 30 days'}</label>
    {note && !error && <p role="status">{note}</p>}
    {error && <p role="alert">{error}</p>}
    <button className="primary danger" disabled={busy || !ready}>{busy?'Deleting…':when==='now'?'Delete my account permanently':'Delete my account in 30 days'}</button>
    <button type="button" disabled={busy} onClick={onBack}>Back to settings</button>
  </form>
}
