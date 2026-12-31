'use client'
import Link from 'next/link'
import {useEffect,useRef,useState} from 'react'
import {api,type User} from './model'
import {DeleteAccount,Initial} from './community'
import {Menu} from './menu'
import {called} from './anonymous'
import {Decide,deleteComment,hideStory,looksFine,restoreAccount,seeWriter,showStory,suspendAccount,type Decision} from './moderation'
import {Modal} from './shell'
import {reasons} from './safety'

type Member=User & {email:string,created_at:string,suspended:boolean,is_admin:boolean,post_count:number,delete_after:string|null}
/** Who wrote an anonymous story. Shown only after giving a reason, until the panel is closed. */
type Writer={id:string,username:string,display_name:string|null,created_at:string,suspended:boolean,is_admin:boolean,report_count:number}
type Shareable={id:string,body:string,credit:string,share_at:string,share_ended_at:string|null}
type Summary={members:number,new_members:number,suspended:number,posts:number,new_posts:number,comments:number,reports?:number}
type Status='pending'|'reviewing'|'resolved'|'dismissed'
type Item={id:string,reason:string,details:string,created_at:string,resolved_at:string|null,post_id:string|null,comment_id:string|null,status:Status,
  // All null when it is about the writer of an anonymous story.
  anonymous:boolean,user_id:string|null,username:string|null,display_name:string|null,joined_at:string,suspended:boolean,is_admin:boolean,post_count:number,report_count:number,action_count:number,
  hidden:boolean,gone:boolean,reporter:string|null,excerpt:string|null}
type Hidden={id:string,hidden_at:string,created_at:string,excerpt:string,username:string|null,reason:string|null}
type Entry={id:string,admin_name:string,action:string,target_name:string,reason:string,previous:Record<string,unknown>,created_at:string}
const day=(at:string)=>new Date(at).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})
const moment=(at:string)=>new Date(at).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})
const statuses:Record<Status,string>={pending:'Pending',reviewing:'Under review',resolved:'Resolved',dismissed:'Dismissed'}
const people=(n:number,one:string,many=one+'s')=>n+' '+(n===1?one:many)

/** Loads a list page by page. An answer that arrives late never replaces a newer one. */
function usePages<T extends {id:string}>(path:string,key:string){
  const [items,setItems]=useState<T[]|null>(null)
  const [cursor,setCursor]=useState<string|null>(null)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const request=useRef(0)
  async function load(next:string|null=null){
    const id=++request.current
    setBusy(true);setError('')
    try{
      const page=await api<Record<string,T[]> & {next_cursor:string|null}>(path+(next?(path.includes('?')?'&':'?')+'cursor='+encodeURIComponent(next):''))
      if(id!==request.current)return
      setItems(old=>next?[...old??[],...page[key].filter(x=>!old?.some(y=>y.id===x.id))]:page[key]);setCursor(page.next_cursor)
    }catch(e){if(id===request.current)setError((e as Error).message)}
    finally{if(id===request.current)setBusy(false)}
  }
  useEffect(()=>{setItems(null);setCursor(null);void load()},[path])
  const foot=<>
    {!items && !error && <p role="status">loading…</p>}
    {error && <p role="alert">{error} <button onClick={()=>load()}>try again</button></p>}
    {cursor && !error && <button disabled={busy} onClick={()=>load(cursor)}>{busy?'loading…':'load more'}</button>}
  </>
  return {items,load,foot}
}
function useSearch(){
  const [input,setInput]=useState(''),[q,setQuery]=useState('')
  useEffect(()=>{const timer=setTimeout(()=>setQuery(input.trim()),280);return ()=>clearTimeout(timer)},[input])
  return {input,setInput,q}
}

function useWriters(){
  const [writers,setWriters]=useState<Record<string,Writer>>({})
  const [asking,look]=useState<string|null>(null)
  return {writers,look,dialog:asking && <Decide decision={seeWriter(asking)} close={()=>look(null)} done={found=>{
    if(found)setWriters(old=>({...old,[asking]:found as Writer}))
    look(null)
  }}/>}
}
function FoundWriter({writer:w}:{writer:Writer}){
  return <p className="foundWriter">Written by <b>@{w.username}</b>{w.display_name && ' ('+w.display_name+')'}. Joined {day(w.created_at)}, reported {people(w.report_count,'time')}{w.suspended && ', suspended now'}. Keep this to yourself.</p>
}

function Reports({close,changed}:{close:()=>void,changed:()=>void}){
  const [status,setStatus]=useState<Status>('pending')
  const {input,setInput,q}=useSearch()
  const {items,load,foot}=usePages<Item>('/admin/reports?'+new URLSearchParams({status,q}),'reports')
  const [decision,setDecision]=useState<Decision|null>(null)
  const {writers,look,dialog}=useWriters()
  const [busy,setBusy]=useState(false)
  const [note,setNote]=useState('')
  const refresh=()=>{void load();changed()}
  // A decision covers the open reports about the same thing in this list, and names each of them.
  // One that is not listed here has not been read, so it stays open.
  const about=(r:Item)=>r.comment_id??r.post_id??r.user_id
  const together=(r:Item)=>[r,...(items??[]).filter(x=>x.id!==r.id && about(x)===about(r) && (x.status==='pending' || x.status==='reviewing'))].slice(0,200)
  const seen=(r:Item)=>together(r).map(({id,status})=>({id,status}))
  async function start(item:Item){
    setBusy(true);setNote('')
    try{await api('/admin/reports/'+item.id+'/status','POST',{status:'reviewing',seen:seen(item)})}
    catch(e){setNote((e as Error).message+' The list is up to date now.')}
    refresh();setBusy(false)
  }
  const account=(u:Pick<Writer,'id'|'username'|'is_admin'|'suspended'>|null)=>u && !u.is_admin && (u.suspended?{label:'Restore account',onSelect:()=>setDecision(restoreAccount(u.id,u.username))}:
    {label:'Suspend account',danger:true,onSelect:()=>setDecision(suspendAccount(u.id,u.username))})
  const settle=(r:Item,next:'resolved'|'dismissed'):Decision=>{const n=together(r).length-1,also=n?' This also closes '+(n===1?'the other report':'the '+n+' other reports')+' about the same thing in this list.':'';return {method:'POST',path:'/admin/reports/'+r.id+'/status',data:{status:next,seen:seen(r)},
    title:next==='resolved'?'Mark as resolved?':'Dismiss this report?',action:next==='resolved'?'Mark as resolved':'Dismiss report',
    text:next==='resolved'?'Use this once you have dealt with it.'+also:'Use this when nothing is wrong. Nothing happens to '+(r.username?'@'+r.username:'the writer')+'.'+also}}
  return <>
    <div className="adminFilters" role="group" aria-label="Report status">{Object.entries(statuses).map(([key,name])=>
      <button key={key} aria-pressed={key===status} onClick={()=>{setNote('');setStatus(key as Status)}}>{name}</button>)}</div>
    <input type="search" aria-label="Search reports" placeholder="Search people or words" maxLength={100} value={input} onChange={e=>setInput(e.target.value)}/>
    {note && <p role="status">{note}</p>}
    {items?.map(r=>{const writer=r.anonymous && r.post_id?writers[r.post_id]:undefined;return <div className="reportRow" key={r.id}>
      <b>{reasons[r.reason]??r.reason}</b>
      <small>{r.comment_id?'Comment':r.post_id?'Story':'Profile'} by {called(r.username)} · reported by {r.reporter?'@'+r.reporter:'a deleted account'} · {day(r.created_at)}</small>
      {r.excerpt && <blockquote dir="auto">{r.excerpt}</blockquote>}
      {r.details && <p dir="auto">“{r.details}”</p>}
      {writer && <FoundWriter writer={writer}/>}
      <small>{r.username?<>@{r.username}: joined {day(r.joined_at)}, {people(r.post_count,'story','stories')}, reported {people(r.report_count,'time')}, {people(r.action_count,'past action')}{r.suspended && ', suspended now'}</>:'Posted anonymously'}{r.hidden && ' · this story is hidden'}{r.gone && ' · deleted since'}</small>
      <div>
        {/* A plain link, so the browser announces a new comment even on the post that is already open. */}
        {!r.hidden && !r.gone && <a href={r.post_id?'/post/'+r.post_id+(r.comment_id?'#comment-'+r.comment_id:''):'/u/'+r.username} onClick={close}>Open</a>}
        {r.status==='pending' && <button disabled={busy} onClick={()=>start(r)}>Start review</button>}
        {(r.status==='pending' || r.status==='reviewing') && <><button disabled={busy} onClick={()=>setDecision(settle(r,'resolved'))}>Resolve</button>
          <button disabled={busy} onClick={()=>setDecision(settle(r,'dismissed'))}>Dismiss</button></>}
        <Menu label={'More actions for this report about '+called(r.username)} items={[
          !!r.post_id && !r.comment_id && !r.hidden && !r.gone && {label:'Hide story',onSelect:()=>setDecision(hideStory(r.post_id!,r.username))},
          r.hidden && !r.comment_id && {label:'Restore story',onSelect:()=>setDecision(showStory(r.post_id!,r.username))},
          !!r.comment_id && !r.gone && {label:'Delete comment',danger:true,onSelect:()=>setDecision(deleteComment(r.post_id!,r.comment_id!,r.username))},
          r.anonymous && !writer && {label:'See who wrote it',onSelect:()=>look(r.post_id)},
          account(writer??(r.user_id && r.username?{id:r.user_id,username:r.username,is_admin:r.is_admin,suspended:r.suspended}:null))]}/>
      </div>
    </div>})}
    {items?.length===0 && <p>{q?'No reports match.':'No '+statuses[status].toLowerCase()+' reports.'}</p>}
    {foot}
    {dialog}
    {decision && <Decide decision={decision} close={()=>setDecision(null)} done={()=>{setDecision(null);refresh()}}/>}
  </>
}
function HiddenStories(){
  const {items,load,foot}=usePages<Hidden>('/admin/hidden','stories')
  const {writers,look,dialog}=useWriters()
  const [decision,setDecision]=useState<Decision|null>(null)
  return <>
    {items?.map(s=><div className="reportRow" key={s.id}>
      <b>{called(s.username)}</b><small>Written {day(s.created_at)} · hidden {day(s.hidden_at)}</small>
      <blockquote dir="auto">{s.excerpt}</blockquote>
      {s.reason && <p dir="auto">Reason: {s.reason}</p>}
      <div><button onClick={()=>setDecision(showStory(s.id,s.username))}>Restore story</button>{!s.username && !writers[s.id] && <button onClick={()=>look(s.id)}>See who wrote it</button>}</div>
      {writers[s.id] && <FoundWriter writer={writers[s.id]}/>}
    </div>)}
    {dialog}
    {items?.length===0 && <p>No hidden stories. You can hide one from its three-dot menu.</p>}
    {foot}
    {decision && <Decide decision={decision} close={()=>setDecision(null)} done={()=>{setDecision(null);void load()}}/>}
  </>
}
/** Stories whose writers let Scarr show them elsewhere. */
function Shareables({close}:{close:()=>void}){
  const [state,setState]=useState<'allowed'|'stopped'>('allowed')
  const {items,foot}=usePages<Shareable>('/admin/shareable?state='+state,'stories')
  const [copied,setCopied]=useState('')
  async function copy(s:Shareable){
    const text=s.body+'\n\n— '+s.credit+', on Scarr\n'+location.origin+'/post/'+s.id
    try{await navigator.clipboard.writeText(text);setCopied(s.id);setTimeout(()=>setCopied(''),2500)}
    catch{window.prompt('Copy this',text)}
  }
  return <>
    <div className="adminFilters" role="group" aria-label="Permission">{([['allowed','Allowed'],['stopped','Turned off']] as const).map(([key,name])=>
      <button key={key} aria-pressed={key===state} onClick={()=>setState(key)}>{name}</button>)}</div>
    <p className="muted">{state==='allowed'?'These writers let Scarr share their story in other apps. Always use the credit shown. Check here again before you post one.':'These writers changed their mind. Don’t share these, and take down what you can.'}</p>
    {items?.map(s=><div className="reportRow" key={s.id}>
      <b dir="auto">{s.credit}</b><small>{s.share_ended_at?'Turned off '+day(s.share_ended_at):'Allowed '+day(s.share_at)}</small>
      <blockquote dir="auto">{[...s.body].length>280?[...s.body].slice(0,280).join('')+'…':s.body}</blockquote>
      <div><a href={'/post/'+s.id} onClick={close}>Open</a>{state==='allowed' && <button onClick={()=>copy(s)}>{copied===s.id?'Copied':'Copy story and credit'}</button>}</div>
    </div>)}
    {items?.length===0 && <p>{state==='allowed'?'No stories yet. Writers can allow this when they publish, or later on their own story.':'Nobody has turned it off.'}</p>}
    {foot}
  </>
}
type Unread={id:string,kind:'story'|'account',reason:'same_words'|'same_link'|'same_about',detail:string,times:number,at:string,excerpt:string,username:string|null}
const why=(r:Unread)=>r.reason==='same_words'?people(r.times,'story','stories')+' with nearly the same words':r.reason==='same_about'?people(r.times,'profile')+' with the same bio':r.detail+' appears in '+people(r.times,r.kind==='story'?'story':'profile',r.kind==='story'?'stories':'profiles')
/** Repeated words and links. Often a sign of promotion, so a person has a look. Nothing is hidden by itself. */
function Review({close}:{close:()=>void}){
  const [found,setFound]=useState<{items:Unread[],more:boolean}|null>(null)
  const [error,setError]=useState('')
  const [decision,setDecision]=useState<Decision|null>(null)
  const load=()=>{setError('');api<{items:Unread[],more:boolean}>('/admin/review').then(setFound).catch(e=>setError(e.message))}
  useEffect(load,[])
  return <>
    <p className="muted">Stories and profiles that repeat the same words or links. This can be promotion, or just chance. Nothing here was hidden.</p>
    {found?.items.map(r=><div className="reportRow" key={r.id}>
      <b dir="auto">{why(r)}</b><small>{r.kind==='story'?'Story':'Profile'} by {called(r.username)} · {day(r.at)}</small>
      {r.excerpt && <blockquote dir="auto">{r.excerpt}</blockquote>}
      <div><a href={r.kind==='story'?'/post/'+r.id:'/u/'+r.username} onClick={close}>Open</a>
        <button onClick={()=>setDecision(looksFine(r.id,r.kind,r.username))}>Looks fine</button>
        {r.kind==='story' && <button onClick={()=>setDecision(hideStory(r.id,r.username))}>Hide story</button>}</div>
    </div>)}
    {found?.items.length===0 && <p>Nothing repeated right now.</p>}
    {found?.more && <p className="muted">There are more. They show up as you go through these.</p>}
    {!found && !error && <p role="status">loading…</p>}
    {error && <p role="alert">{error} <button onClick={load}>try again</button></p>}
    {decision && <Decide decision={decision} close={()=>setDecision(null)} done={()=>{setDecision(null);load()}}/>}
  </>
}
const counted:Record<string,string>={view:'Opened',arrive:'First page of a visit',story_read:'Read to the end, about 20 seconds or more',next_story:'Opened a second story',LCP:'Main content appeared',INP:'Reacted to a tap',CLS:'Page stayed still'}
const counts:Record<string,string>={search:'from a search engine',paid:'from an advert',link:'from a link elsewhere',direct:'directly, or from an app that doesn’t say',unknown:'origin unknown, or back after a break',good:'quickly enough','needs-improvement':'a little slow',poor:'too slow'}
const kindOf:Record<string,string>={home:'the front page',stories:'the archive',topic:'a topic',story:'a story',writer:'a writer’s page',guide:'How Scarr works'}
type Tally={name:string,page:string,detail:string,count:number|null}
type Share={visits:number|null,went_on:number|null,share:number|null}
const wentOn=(s:Share)=>s.share===null?'too few to show':s.went_on+' ('+s.share+'%)'
const Tallies=({of}:{of:Tally[]})=><>{of.map(c=><div className="adminRow" key={c.name+c.page+c.detail}><span>{counted[c.name]??c.name}<small>{c.page}{c.detail && ', '+(c.name==='CLS'?{good:'yes','needs-improvement':'moved a little',poor:'moved a lot'}[c.detail]:counts[c.detail]??c.detail)}</small></span><b>{c.count??'under 5'}</b></div>)}</>
function Reading(){
  const [data,setData]=useState<{on:boolean,counts:Tally[],search:Share,visits:(Share & {source:string,landing:string})[],before:Tally[]}|null>(null)
  const [error,setError]=useState('')
  useEffect(()=>{api<NonNullable<typeof data>>('/admin/reading').then(setData).catch(e=>setError(e.message))},[])
  if(error)return <p role="alert">{error}</p>
  if(!data)return <p role="status">loading…</p>
  return <>
    <p className="muted">{data.on?'Totals for the last 28 days. They never say who, or which story. Visitors who asked not to be tracked are not counted.':'Counting is off. The README says how to turn it on, and what to do first.'}</p>
    {(data.on || !!data.visits.length) && <div role="group" aria-label="From search to a second story">
      <div className="adminRow"><span>Went on to a second story after a search<small>{data.search.share===null?'Not enough visits yet. This needs at least 5 that went on and 5 that didn’t.':
        data.search.went_on+' of '+data.search.visits+' visits that came from a search engine and began on a story'}</small></span><b>{data.search.share===null?'–':data.search.share+'%'}</b></div>
    </div>}
    {!!data.visits.length && <div role="group" aria-label="Where visits began"><h3>Where visits began</h3>
      {data.visits.map(v=><div className="adminRow" key={v.source+v.landing}><span>On {kindOf[v.landing]??v.landing}, {counts[v.source]??v.source}<small>Went on to a second story: {wentOn(v)}</small></span><b>{v.visits??'under 5'}</b></div>)}</div>}
    {!!data.counts.length && <div role="group" aria-label="What was opened"><h3>What was opened</h3><Tallies of={data.counts}/></div>}
    {!!data.before.length && <div role="group" aria-label="Counted the earlier way"><h3>Counted the earlier way</h3>
      <p className="muted">Arrivals and second stories used to be counted separately, so no share can be worked out from these. They are not part of the numbers above.</p><Tallies of={data.before}/></div>}
    {data.on && !data.counts.length && !data.visits.length && <p>Nothing counted yet.</p>}
  </>
}
const did:Record<string,string>={review_fine:'found nothing wrong with',see_writer:'looked up who wrote a story by',hide_story:'hid a story by',restore_story:'restored a story by',delete_story:'deleted a story by',delete_comment:'deleted a comment by',
  suspend_account:'suspended',restore_account:'restored',delete_account:'deleted the account of',
  report_reviewing:'started reviewing a report about',report_resolved:'resolved a report about',report_dismissed:'dismissed a report about'}
function before({previous:p}:Entry){
  if(typeof p.status==='string')return statuses[p.status as Status]??p.status
  if(typeof p.hidden==='boolean')return p.hidden?'hidden':'visible'
  if(p.visible)return 'visible'
  if(typeof p.suspended==='boolean')return (p.suspended?'suspended':'active')+(typeof p.posts==='number'?', '+people(p.posts,'story','stories'):'')
  return ''
}
function History(){
  const {input,setInput,q}=useSearch()
  const {items,foot}=usePages<Entry>('/admin/history?'+new URLSearchParams({q}),'actions')
  return <>
    <input type="search" aria-label="Search history" placeholder="Search people or reasons" maxLength={100} value={input} onChange={e=>setInput(e.target.value)}/>
    {items?.map(e=><div className="reportRow" key={e.id}>
      <span><b>@{e.admin_name}</b> {did[e.action]??e.action} <b>{e.target_name==='Anonymous'?e.target_name:'@'+e.target_name}</b></span>
      <small>{moment(e.created_at)}{before(e) && ' · before: '+before(e).toLowerCase()}</small>
      {e.reason && <p dir="auto">“{e.reason}”</p>}
    </div>)}
    {items?.length===0 && <p>{q?'Nothing matches.':'Nothing yet. Every moderation action is listed here.'}</p>}
    {foot}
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
  const [tab,setTab]=useState<'members'|'reports'|'review'|'reading'|'hidden'|'sharing'|'history'>('members')
  const [decision,setDecision]=useState<Decision|null>(null)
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
        {([['members','Members'],['reports','Reports'+(totals?.reports?' ('+totals.reports+')':'')],['review','Review'],['hidden','Hidden'],['sharing','Shareable'],['history','History'],['reading','Reading']] as const).map(([key,name])=>
          <button key={key} aria-pressed={key===tab} onClick={()=>setTab(key)}>{name}</button>)}
      </div>
      {tab==='reports'?<Reports close={close} changed={count}/>:tab==='review'?<Review close={close}/>:tab==='reading'?<Reading/>:tab==='hidden'?<HiddenStories/>:tab==='sharing'?<Shareables close={close}/>:tab==='history'?<History/>:<>
      <input type="search" aria-label="Search members" placeholder="Search name, username or email" maxLength={100}
        value={input} onChange={e=>setInput(e.target.value)}/>
      {error && <p role="alert">{error}</p>}
      {people.map(p=><div className="adminRow" key={p.id}>
        <Link href={'/u/'+p.username} onClick={close}><Initial name={p.display_name||p.username} id={p.id} version={p.avatar_version}/>
          <span>{p.display_name||'@'+p.username}{p.is_admin && <em>admin</em>}{p.suspended && <em className="off">suspended</em>}{p.delete_after && <em className="off">leaving {day(p.delete_after)}</em>}
            <small>@{p.username} · {p.email}</small>
            <small>{p.post_count} {p.post_count===1?'post':'posts'} · joined {new Date(p.created_at).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})}</small>
          </span></Link>
        <div>
          {!p.is_admin && <button disabled={busy} aria-label={(p.suspended?'Restore @':'Suspend @')+p.username} onClick={()=>setDecision((p.suspended?restoreAccount:suspendAccount)(p.id,p.username))}>{p.suspended?'Restore':'Suspend'}</button>}
          <button className="removeUser" disabled={busy} aria-label={'Delete @'+p.username} onClick={()=>setRemoving(p)}>Delete</button>
        </div>
      </div>)}
      {!people.length && !busy && !error && <p>No members found.</p>}
      {busy && <p role="status">loading…</p>}
      {(cursor || error) && <button disabled={busy} onClick={()=>load(error?null:cursor)}>{error?'try again':'load more'}</button>}
      <p className="muted">To hide or delete a story, open it and use its three-dot menu.</p>
      </>}
    </div>
    {decision && <Decide decision={decision} close={()=>setDecision(null)} done={()=>{setDecision(null);void load(null);count()}}/>}
  </Modal>
}
