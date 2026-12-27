'use client'
import Link from 'next/link'
import {useEffect,useState,type FormEvent} from 'react'
import {api,type Profile,type Settings,type User} from './model'
import {Initial} from './community'
import {Modal,useSession} from './shell'

export const reasons:Record<string,string>={
  spam:'Spam or advertising',harassment:'Harassment or bullying',hate:'Hate speech',sexual:'Sexual content',
  danger:'Violence, self-harm or danger',copied:'Copied or AI-written',other:'Something else'
}
export function Report({kind,id,label='report'}:{kind:'post'|'comment'|'member',id:string,label?:string}){
  const {user,signIn}=useSession()
  const [open,setOpen]=useState(false)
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
      if((e as {status:number}).status===401){setOpen(false);signIn({kind:'login'})}
      else setError((e as Error).message)
    }finally{setBusy(false)}
  }
  return <>
    <button type="button" className="report" aria-label={'report this '+kind} onClick={()=>user?setOpen(true):signIn({kind:'login'})}>{label}</button>
    {open && <Modal title={already?'Already reported':sent?'Report sent':'Report this '+kind} close={()=>{if(!busy){setOpen(false);setSent(false);setAlready(null)}}}>
      {already?<div role="status"><p>You already reported this {kind==='member'?'profile':kind}, and an administrator hasn’t handled it yet. This new report was not added.</p>
        <p>They have your first one: <b>{reasons[already.reason]??already.reason}</b>{already.details && <>, “{already.details}”</>}.</p>
        <p>You can report it again once that one has been handled.</p></div>:sent?<p role="status">Thank you. An administrator will look at it. The person isn’t told who reported them.</p>:
      <form className="editProfile" onSubmit={send}>
        <label>What’s wrong?<select name="reason" required defaultValue="">
          <option value="" disabled>Choose a reason</option>
          {Object.entries(reasons).map(([key,text])=><option key={key} value={key}>{text}</option>)}
        </select></label>
        <label>Anything to add? (optional)<textarea name="details" rows={3} maxLength={500}/></label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy?'Sending…':'Send report'}</button>
      </form>}
    </Modal>}
  </>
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
export function MemberSafety({person:p}:{person:Profile}){
  const {user,signIn}=useSession()
  const [asking,setAsking]=useState(false)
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
  return <div className="memberSafety">
    {!user?.is_admin && !p.blocked_by_me && <button onClick={()=>user?setAsking(true):signIn({kind:'login'})}>Block</button>}
    <Report kind="member" id={p.id} label="Report"/>
    {asking && <Modal title={'Block @'+p.username+'?'} close={()=>{if(!busy)setAsking(false)}}>
      <p>You won’t see each other’s posts, comments or profiles while signed in, and any follows between you end. They aren’t told. Your public posts can still be read by someone who is signed out.</p>
      {error && <p role="alert">{error}</p>}
      <div className="row"><button disabled={busy} onClick={()=>setAsking(false)}>cancel</button><button className="primary" disabled={busy} onClick={block}>Block</button></div>
    </Modal>}
  </div>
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
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const ready=typed.trim().toLowerCase()===user?.username && (!account.password_set || !!password)
  async function leave(e:FormEvent){
    e.preventDefault()
    if(busy || !ready || !user)return
    setBusy(true);setError('')
    try{
      await api('/me','DELETE',{username:typed,password})
      try{for(const name of ['v1','published'])localStorage.removeItem('longhand:'+name+':'+user.id)}catch{}
      location.replace('/')
    }catch(e){setError((e as Error).message);setBusy(false)}
  }
  return <form className="editProfile settingsView" onSubmit={leave}>
    <p>This permanently deletes your profile, posts, comments, likes, saved posts and follows. It can’t be undone. Download your data first if you want a copy.</p>
    <label>Type <b>{user?.username}</b> to confirm<input autoComplete="off" autoCapitalize="none" required value={typed} onChange={e=>setTyped(e.target.value)}/></label>
    {account.password_set && <label>Your password<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></label>}
    {error && <p role="alert">{error}</p>}
    <button className="primary danger" disabled={busy || !ready}>{busy?'Deleting…':'Delete my account permanently'}</button>
    <button type="button" disabled={busy} onClick={onBack}>Back to settings</button>
  </form>
}
