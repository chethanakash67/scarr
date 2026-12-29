'use client'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import Link from 'next/link'
import {ProfileCard} from './community'
import {api,type Feed,type Profile} from './model'
import {EditProfile} from './profile-editor'
import {Glyph} from './profile-art'
import {Icon,Write,useSession} from './shell'
import {Story} from './timeline'
import {arrived,keep,keepScroll,latest,restored} from './restore'

type Reply={id:string,body:string,created_at:string,post_id:string,excerpt:string,username:string|null,by_author?:boolean,display_name:string|null,is_reply?:boolean,reply_to_username?:string|null}
type PageData=Partial<Feed> & {replies?:Reply[],totals?:{stories:number,likes:number,been:number,comments:number}}
type Metrics={likes:number,comments:number,words:number,posts:number,daily:{date:string,count:number}[]}
const views={posts:'Posts',top:'Most liked',replies:'Replies',anonymous:'Anonymous',saved:'Saved',insights:'Insights'}
type View=keyof typeof views
// The Replies tab has two lists for its owner: answers from others and their own comments.
type Listed=Exclude<View,'insights'>|'received'
function date(value:string){
  return new Date(value).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})
}

function About({p,edit}:{p:Profile,edit?:(section:'about'|'links')=>void}){
  const [expanded,setExpanded]=useState(false)
  const w=p.writer
  const languages=w.languages?.join(', ')
  const links=w.links??[]
  const more=!!(w.work || w.education || languages || w.topics?.length || links.length || p.about.length>130)
  const hasDetails=!!p.about || more
  return <aside className="writerDetails">
    <section className={'panel bio'+(more && !expanded?' compactBio':'')}>
      <div className="row"><h2>About</h2>
        {edit && <button onClick={()=>edit?.('about')} aria-label="Edit about"><Icon name="write"/></button>}
      </div>
      {p.about && <p dir="auto">{p.about}</p>}
      {!hasDetails && edit && <button className="introPrompt" onClick={()=>edit?.('about')}>Add a bio, topics and languages <Icon name="arrow"/></button>}
      {!hasDetails && !edit && <p>Member since {date(p.created_at)}</p>}
      <div id="extraDetails">
      <div className="backgroundInfo">
        {w.work && <div><Glyph name="work"/><span><small>Work</small>{w.work}</span></div>}
        {w.education && <div><Glyph name="education"/><span><small>Education</small>{w.education}</span></div>}
        {languages && <div><Glyph name="languages"/><span><small>Languages</small>{languages}</span></div>}
      </div>
      {!!w.topics?.length && <><h3>Writes about</h3>
        <div className="topicList">{w.topics.map(t=><span key={t}>{t}</span>)}</div></>}
      {!!links.length && <><h3>Links</h3>{links.map(({url,label},i)=>
        <a key={i} className="writerLink" href={url} rel="nofollow noopener noreferrer" target="_blank">
          <Glyph name="link"/><span>{label}<small>{new URL(url).hostname}</small></span><Icon name="arrow"/>
        </a>)}</>}
      {!links.length && edit && <button onClick={()=>edit('links')} className="introPrompt"><Glyph name="link"/>Add social links</button>}
      </div>
      {more && <button className="moreAbout" aria-controls="extraDetails" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
        {expanded?'Show less':'More about '+(p.display_name?.split(' ')[0]||'@'+p.username)} <Icon name="down"/>
      </button>}
    </section>
  </aside>
}

function Insights(){
  const [data,setData]=useState<Metrics>()
  const [error,setError]=useState('')
  useEffect(()=>{
    api<Metrics>('/me/insights').then(setData).catch(e=>setError(e.message))
  },[])
  if(error)return <p role="alert">{error}</p>
  if(!data)return <p role="status">Loading insights…</p>
  const high=Math.max(1,...data.daily.map(d=>d.count))
  const days=data.daily.filter(d=>d.count).length
  const total=data.daily.reduce((sum,d)=>sum+d.count,0)
  return <section className="panel insightPanel">
    <h2>Writing insights</h2>
    <p>All published posts</p>
    <div className="totals">
      {Object.entries({Posts:data.posts,Words:data.words,Likes:data.likes,Comments:data.comments}).map(([key,value])=>
        <div key={key}><b>{value.toLocaleString('en-US')}</b>{key}</div>)}
    </div>
    <h3>Last 28 days</h3>
    <p>{total} {total===1?'post':'posts'} across {days} active {days===1?'day':'days'}</p>
    <div className="activityChart">{data.daily.map(d=>
      <div key={d.date} tabIndex={0} aria-label={date(d.date)+', posts '+d.count}>
        <span>{date(d.date)} · {d.count}</span>
        <i style={{height:d.count?100*d.count/high+'%':'2px'}} className={d.count?'filled':''}/>
      </div>)}</div>
    <div className="row chartDates"><small>{date(data.daily[0].date)}</small><small>Today (UTC)</small></div>
  </section>
}

function ReplyItem({reply:r,received}:{reply:Reply,received:boolean}){
  // Name the person who was answered. If they can’t be shown, say whose post it is.
  const to=!received && r.reply_to_username
  const about=received?'The author of an anonymous story replied to you':r.by_author?'On your anonymous story, as Anonymous':(r.is_reply?'Reply':'Comment')+' on an anonymous story'
  return <article className="replyItem">
    <div className="row">{!to && !r.username?<b>{about}</b>:<Link href={'/u/'+(to||r.username)}>{received?<>{r.display_name} @{r.username} replied to you</>:to?'Reply to @'+to:(r.is_reply?'Reply':'Comment')+' on @'+r.username+'’s post'}</Link>}
      {received && <time dateTime={r.created_at}>{date(r.created_at)}</time>}</div>
    <Link className="replyLink" href={'/post/'+r.post_id+'#comment-'+r.id}>
      <blockquote dir="auto">{received && <small>Your comment</small>}{r.excerpt}</blockquote>
      <p dir="auto">{r.body}</p>
      <span>Open conversation <Icon name="arrow"/></span>
    </Link>
  </article>
}

// A post taken out of Saved on its own page must not come back with the list.
function again(page:PageData,view:Listed):PageData{
  if(!page.posts)return page
  const posts=latest(page.posts)
  return {...page,posts:view==='saved'?posts.filter(p=>p.bookmarked):posts}
}
function Collection({p,initial,view,own}:{p:Profile,initial:Feed,view:Listed,own:boolean}){
  const place='profile:'+p.id+':'+view
  const [start]=useState(()=>restored<{page:PageData,q:string}>(place))
  const [input,setInput]=useState(start?.value.q??'')
  const [q,setQuery]=useState(start?.value.q??'')
  const [version,refresh]=useState(0)
  const [page,setPage]=useState<PageData>(()=>start?again(start.value.page,view):view==='posts'?initial:{})
  const [loading,setLoading]=useState(!start && view!=='posts')
  const [error,setError]=useState('')
  const request=useRef(0)
  const endpoint=view==='received'?'/me/replies':view==='replies'?'/accounts/'+p.id+'/replies':view==='saved'?'/me/bookmarks':view==='anonymous'?'/me/anonymous':'/users/'+p.username
  const url=endpoint+'?sort='+(view==='top'?'top':'latest')+'&q='+encodeURIComponent(q)
  // The address and version the visible page came from. A restored page needs no request.
  const current=useRef(start?url+'#0':'')
  useEffect(()=>{if(current.current)keep(place,{page,q})},[place,page,q])
  useLayoutEffect(()=>{
    if(start)window.scrollTo(0,start.y)
    return keepScroll(place,start?.y)
  },[place,start])
  useEffect(()=>{
    const timer=setTimeout(()=>setQuery(input.trim()),280)
    return ()=>clearTimeout(timer)
  },[input])
  useEffect(()=>{
    if(current.current===url+'#'+version)return
    current.current=''
    const id=++request.current
    setError('');setLoading(true)
    api<PageData>(url).then(data=>{
      if(id!==request.current)return
      arrived(data.posts??[])
      current.current=url+'#'+version;setPage(data)
    })
      .catch(e=>{if(id===request.current){setError(e.message);setPage({})}})
      .finally(()=>{if(id===request.current)setLoading(false)})
    return ()=>{request.current++}
  },[url,version])
  async function loadMore(){
    if(!page.next_cursor || loading)return
    const id=++request.current
    setError('');setLoading(true)
    try{
      const next=await api<PageData>(url+'&cursor='+encodeURIComponent(page.next_cursor))
      if(id!==request.current)return
      arrived(next.posts??[])
      setPage(prev=>({...next,
        posts:[...(prev.posts??[]),...(next.posts??[]).filter(p=>!prev.posts?.some(old=>old.id===p.id))],
        replies:[...(prev.replies??[]),...(next.replies??[]).filter(r=>!prev.replies?.some(old=>old.id===r.id))]
      }))
    }catch(e){if(id===request.current)setError((e as Error).message)}
    finally{if(id===request.current)setLoading(false)}
  }
  const empty=!page.posts?.length && !page.replies?.length
  const intro=view==='anonymous'?'Stories you publish anonymously show up here, only for you.':view==='saved'?'Save a post to read it here later.':view==='received'?'No one has replied to your comments yet.':view==='replies'?(own?'You haven’t commented yet.':'No replies yet.'):
    own?'Share your first story':'No posts yet.'
  return <>
    <div className="collectionTools">
      <label><Glyph name="search"/><input type="search" maxLength={100} aria-label="Search this section"
        placeholder={view==='received'||view==='replies'?'Search replies':view==='saved'?'Search saved posts':view==='anonymous'?'Search your anonymous stories':'Search posts'}
        value={input} onChange={e=>setInput(e.target.value)}/></label>
      {own && (view==='posts'||view==='top'||view==='anonymous') && <Write/>}
    </div>
    {!!page.totals?.stories && <p className="hiddenTotals">{([['stories','story','stories'],['likes','like','likes'],['been','been there','been there'],['comments','comment','comments']] as const).map(([key,one,many])=>
      <span key={key}><b>{page.totals![key]}</b> {page.totals![key]===1?one:many}</span>)}</p>}
    {page.posts?.map(post=><Story key={post.id} post={post}
      onPin={view==='posts'?()=>refresh(n=>n+1):undefined}
      onUnsave={view==='saved'?()=>setPage(prev=>({...prev,posts:prev.posts?.filter(item=>item.id!==post.id)})):undefined}/>)}
    {page.replies?.map(r=><ReplyItem key={r.id} reply={r} received={view==='received'}/>)}
    {error && <p role="alert">{error} <button onClick={()=>refresh(n=>n+1)}>Retry</button></p>}
    {!loading && !error && empty && !page.next_cursor && <div className="panel emptyWriter">
      <Glyph size={28} name={q?'search':view==='saved'?'saved':view==='anonymous'?'lock':view==='replies'||view==='received'?'chat':'page'}/>
      <h3>{q?'No results for “'+q+'”':intro}</h3>
      {q?<button onClick={()=>setInput('')}>Clear search</button>:view==='saved'?<Link href="/">Browse the feed</Link>:
        view==='anonymous'?<p>To write one, tick “Post anonymously” before you publish.</p>:own && view!=='replies' && view!=='received' && <p>Once you publish, you can pin up to three posts here.</p>}
    </div>}
    {loading?<p role="status" className="muted">Loading…</p>:page.next_cursor &&
      <footer><button onClick={loadMore}>Load more <Icon name="down"/></button></footer>}
  </>
}

export function WriterPage({initial}:{initial:Feed}){
  const {user}=useSession()
  const p=initial.user!
  const own=user?.id===p.id
  const [editing,setEditing]=useState<'intro'|'about'|'links'|null>(null)
  const [view,setView]=useState<View>(()=>restored<View>('profile:'+p.id)?.value??'posts')
  useEffect(()=>{keep('profile:'+p.id,view)},[p.id,view])
  const [sent,setSent]=useState(()=>!!restored<boolean>('replies:'+p.id)?.value)
  useEffect(()=>{keep('replies:'+p.id,sent)},[p.id,sent])
  const listed:Listed|null=view==='insights'?null:view==='replies' && own && !sent?'received':view
  const edit=own?setEditing:undefined
  const available=(Object.keys(views) as View[]).filter(key=>own || key==='posts' || key==='top' || (key==='replies' && p.show_replies))
  const isPrivate=(key:View)=>key==='saved'||key==='insights'||key==='anonymous'||(key==='replies' && !p.show_replies)
  return <>
    <ProfileCard profile={p} onEdit={()=>setEditing('intro')} onPosts={()=>setView('posts')}/>
    {p.blocked_by_me?<div className="panel emptyWriter"><Glyph size={28} name="lock"/><h3>You blocked @{p.username}</h3>
      <p>Their posts and comments are hidden from you, and yours from them. Unblock them to see their writing.</p></div>:
    <div className="writerGrid">
      <About p={p} edit={edit}/>
      <div id="writing">
        <div className="viewTabs" role="group" aria-label="Profile sections">
          {available.map(key=><button key={key} aria-pressed={key===view} onClick={()=>setView(key)}>
            <Glyph name={key==='saved'?'saved':key==='anonymous'?'lock':key==='insights'?'stats':key==='replies'?'chat':key==='top'?'trend':'page'}/>
            {views[key]}
          </button>)}
        </div>
        {view==='replies' && own && <div className="replyKinds" role="group" aria-label="Which replies">
          <button aria-pressed={!sent} onClick={()=>setSent(false)}>Replies to you</button>
          <button aria-pressed={sent} onClick={()=>setSent(true)}>Your comments</button>
        </div>}
        {(isPrivate(view) || listed==='received') && <div className="privateLabel"><Glyph name="lock" size={14}/>
          {listed==='replies'?'Only you see this list. Comments on posts are public.':view==='anonymous'?'My anonymous stories. Only you can see this section. Everyone else sees these stories without your name.':'Only you can see this section.'}</div>}
        {!listed?<Insights/>:<Collection key={listed} view={listed} p={p} initial={initial} own={own}/>}
      </div>
    </div>}
    {editing && <EditProfile person={p} focus={editing} close={()=>setEditing(null)}/>}
  </>
}
