'use client'
import Link from 'next/link'
import {useEffect,useRef,useState} from 'react'
import {api,type User} from './model'
import {DeleteAccount,Initial} from './community'
import {Modal} from './shell'
import {reasons} from './safety'

type Member=User & {email:string,created_at:string,suspended:boolean,is_admin:boolean,post_count:number}
type Summary={members:number,new_members:number,suspended:number,posts:number,new_posts:number,comments:number,reports?:number}
type Item={id:string,reason:string,details:string,created_at:string,post_id:string|null,comment_id:string|null,username:string,reporter:string|null,excerpt:string|null}

function Reports({close,changed}:{close:()=>void,changed:()=>void}){
  const [items,setItems]=useState<Item[]|null>(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [note,setNote]=useState('')
  const asOf=useRef<string>(undefined)
  async function load(){
    setError('')
    try{
      const list=await api<{reports:Item[],as_of:string}>('/admin/reports')
      asOf.current=list.as_of;setItems(list.reports)
    }catch(e){setError((e as Error).message)}
  }
  useEffect(()=>{void load()},[])
  async function finish(item:Item){
    setBusy(true);setError('');setNote('')
    // Only what this list showed is closed. A complaint that came in since stays open.
    try{await api('/admin/reports/'+item.id+'/close','POST',{as_of:asOf.current});await load();changed()}
    catch(e){
      if((e as {status?:number}).status===404){await load();changed();setNote('That report was already handled. The list is up to date now.')}
      else setError((e as Error).message)
    }
    finally{setBusy(false)}
  }
  return <>
    {note && <p role="status">{note}</p>}
    {items?.map(r=><div className="reportRow" key={r.id}>
      <b>{reasons[r.reason]??r.reason}</b>
      <small>{r.comment_id?'Comment':r.post_id?'Post':'Profile'} by @{r.username} · reported by {r.reporter?'@'+r.reporter:'a deleted account'} · {new Date(r.created_at).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})}</small>
      {r.excerpt && <blockquote dir="auto">{r.excerpt}</blockquote>}
      {r.details && <p dir="auto">“{r.details}”</p>}
      {/* A plain link, so the browser announces a new comment even on the post that is already open. */}
      <div><a href={r.post_id?'/post/'+r.post_id+(r.comment_id?'#comment-'+r.comment_id:''):'/u/'+r.username} onClick={close}>Open</a>
        <button disabled={busy} onClick={()=>finish(r)}>Mark as handled</button></div>
    </div>)}
    {items?.length===0 && <p>No open reports.</p>}
    {items?.length===50 && <p className="muted">Showing the 50 oldest. More appear as you handle these.</p>}
    {!items && !error && <p role="status">loading…</p>}
    {error && <p role="alert">{error} <button onClick={load}>try again</button></p>}
    <p className="muted">Open a post to delete it or a comment on it. Its report then closes by itself.</p>
  </>
}

export function AdminPanel({close}:{close:()=>void}){
  const [totals,setTotals]=useState<Summary|null>(null)
  const [people,setPeople]=useState<Member[]>([])
  const [cursor,setCursor]=useState<string|null>(null)
  const [input,setInput]=useState('')
  const [q,setQuery]=useState('')
  const [busy,setBusy]=useState(true)
  const [error,setError]=useState('')
  const [removing,setRemoving]=useState<Member|null>(null)
  const [reports,setReports]=useState(false)
  const request=useRef(0)
  function count(){api<Summary>('/admin/summary').then(setTotals).catch(()=>{})}
  async function load(next:string|null){
    const id=++request.current
    setBusy(true);setError('')
    try{
      const r=await api<{people:Member[],next_cursor:string|null}>('/admin/users?q='+encodeURIComponent(q)+(next?'&cursor='+encodeURIComponent(next):''))
      if(id!==request.current)return
      setPeople(old=>next?[...old,...r.people]:r.people)
      setCursor(r.next_cursor)
    }catch(e){if(id===request.current)setError((e as Error).message)}
    finally{if(id===request.current)setBusy(false)}
  }
  useEffect(count,[])
  useEffect(()=>{
    const timer=setTimeout(()=>setQuery(input.trim()),280)
    return ()=>clearTimeout(timer)
  },[input])
  useEffect(()=>{void load(null)},[q])
  async function suspend(p:Member){
    if(!p.suspended && !confirm('Suspend @'+p.username+'? They will be signed out and cannot sign in until you restore them. Their posts stay up.'))return
    setBusy(true);setError('')
    try{
      await api('/admin/users/'+p.id+'/suspension',p.suspended?'DELETE':'POST')
      setPeople(old=>old.map(x=>x.id===p.id?{...x,suspended:!p.suspended}:x))
      count()
    }catch(e){setError((e as Error).message)}
    finally{setBusy(false)}
  }
  if(removing)return <DeleteAccount person={removing} close={()=>setRemoving(null)} done={()=>{
    setPeople(old=>old.filter(x=>x.id!==removing.id));setRemoving(null);count()
  }}/>
  return <Modal title="Admin" close={close}>
    <div className="adminPanel">
      {totals && <div className="adminTotals">
        <div><b>{totals.members}</b>members<small>{totals.new_members} new this week</small></div>
        <div><b>{totals.posts}</b>posts<small>{totals.new_posts} new this week</small></div>
        <div><b>{totals.comments}</b>comments<small>{totals.suspended} suspended</small></div>
      </div>}
      <div className="adminTabs" role="group" aria-label="Admin sections">
        <button aria-pressed={!reports} onClick={()=>setReports(false)}>Members</button>
        <button aria-pressed={reports} onClick={()=>setReports(true)}>Reports{totals?.reports?' ('+totals.reports+')':''}</button>
      </div>
      {reports?<Reports close={close} changed={count}/>:<>
      <input type="search" aria-label="Search members" placeholder="Search name, username or email" maxLength={100}
        value={input} onChange={e=>setInput(e.target.value)}/>
      {error && <p role="alert">{error}</p>}
      {people.map(p=><div className="adminRow" key={p.id}>
        <Link href={'/u/'+p.username} onClick={close}><Initial name={p.display_name||p.username} id={p.id} version={p.avatar_version}/>
          <span>{p.display_name||'@'+p.username}{p.is_admin && <em>admin</em>}{p.suspended && <em className="off">suspended</em>}
            <small>@{p.username} · {p.email}</small>
            <small>{p.post_count} {p.post_count===1?'post':'posts'} · joined {new Date(p.created_at).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})}</small>
          </span></Link>
        <div>
          {!p.is_admin && <button disabled={busy} aria-label={(p.suspended?'Restore @':'Suspend @')+p.username} onClick={()=>suspend(p)}>{p.suspended?'Restore':'Suspend'}</button>}
          <button className="removeUser" disabled={busy} aria-label={'Delete @'+p.username} onClick={()=>setRemoving(p)}>Delete</button>
        </div>
      </div>)}
      {!people.length && !busy && !error && <p>No members found.</p>}
      {busy && <p role="status">loading…</p>}
      {(cursor || error) && <button disabled={busy} onClick={()=>load(error?null:cursor)}>{error?'try again':'load more'}</button>}
      <p className="muted">To remove a post or a comment, open it and choose delete.</p>
      </>}
    </div>
  </Modal>
}
