'use client'
import {TagLinks} from './finder'
import {ReportDialog} from './safety'
import {Menu} from './menu'
import {Decide,deleteStory,hideStory,type Decision} from './moderation'
import {AnswerTo,Invitation,invitedNow,useBeen} from './connected'
import {Glyph} from './profile-art'
import {headingEnd,langOf} from './title'
import {isTag,tagNames} from './tags'
import {NoFace,nameless,storyBy} from './anonymous'
import {useSharing} from './sharing'
import {Comments} from './comments'
import {Follow,Initial} from './community'
import Link from 'next/link'
import {useRouter} from 'next/navigation'
import {EditPost,hasKeptEdit,type Edited} from './edit-post'
import {useState,useEffect,useLayoutEffect,useRef} from 'react'
import {arrived,followedAgain,keep,keepScroll,latest,note,restored,stillFollowed} from './restore'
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
/** The writer's own first sentence is the heading. The words stay exactly as they were published. If it
 * is too long for one, a plain description stands above the story instead. */
function SingleBody({post:{body,tags,username,display_name}}:{post:Post}){
  const end=headingEnd(body),gap=end+/^\s*/u.exec(body.slice(end))![0].length
  const topic=tags?.find(isTag),kind=topic?tagNames[topic].toLowerCase()+' story':'story'
  return <>{!end && <h1 className="storyLabel">{(/^[aeiou]/.test(kind)?'An ':'A ')+kind} by <bdi>{username?display_name||'@'+username:nameless}</bdi></h1>}
    <div className="body" dir="auto" lang={langOf(body)}>{end>0 && <h1>{body.slice(0,gap)}</h1>}{end>0?body.slice(gap):body}</div></>
}
const made={typed:'written by hand',spoken:'spoken aloud',both:'written & spoken'}

export function Story({post:given,single=false,onPin,onUnsave}:{post:Post,single?:boolean,onPin?:()=>void,onUnsave?:()=>void}){
  const {user,signIn}=useSession()
  const router=useRouter()
  // What the writer just changed, shown until the server sends the post again.
  const [edited,setEdited]=useState<Partial<Edited>>({})
  const [editing,setEditing]=useState(false)
  const [editable,setEditable]=useState(false)
  const post={...given,...edited}
  const setComments=(n:number)=>{setCommentCount(n);note(post.id,{comment_count:n})}
  const [open,setOpen]=useState(single)
  const [comments,setCommentCount]=useState(post.comment_count)
  const [saved,setSaved]=useState(post.bookmarked)
  const [liked,setLiked]=useState(post.liked_by_me)
  const [count,setCount]=useState(post.like_count)
  const [busy,setBusy]=useState(false)
  const [copied,setCopied]=useState(false)
  const [confirm,setConfirm]=useState(false)
  const [error,setError]=useState('')
  const [reporting,setReporting]=useState(false)
  const [decision,setDecision]=useState<Decision|null>(null)
  const been=useBeen(post,e=>{
    if((e as {status?:number}).status===401)signIn({kind:'been',id:post.id})
    else setError(e.message)
  })
  // Choosing Home or a tab again brings newer numbers for posts already on the page.
  const [from,setFrom]=useState(given)
  if(from!==given){
    setFrom(given);setEdited({});setLiked(given.liked_by_me);setCount(given.like_count)
    setSaved(given.bookmarked);setCommentCount(given.comment_count)
  }
  useEffect(()=>been.reset(given),[given])
  useEffect(()=>{if(user && invitedNow(given.id))been.ask()},[])
  useEffect(()=>{
    const left=Date.parse(given.editable_until??'')-Date.now()
    setEditable(left>0)
    if(!(left>0))return
    if(user && hasKeptEdit(given.id,user.id))setEditing(true)
    const timer=setTimeout(()=>setEditable(false),left)
    return ()=>clearTimeout(timer)
  },[given.id,given.editable_until,user])
  const own=!!user && !!post.is_mine
  const sharing=useSharing(given)
  const removed=()=>single?location.assign('/'):location.reload()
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
    try{await api('/posts/'+post.id,'DELETE');removed()}
    catch(e){
      setConfirm(false);setBusy(false)
      if((e as {status:number}).status===401)signIn({kind:'login'})
      else setError((e as Error).message)
    }
  }
  function corrected(next:Edited){
    const {body,tags,score,made,revision,experience_type}=next
    const change={body,tags,score,made,revision,experience_type}
    setEdited(change);note(post.id,change);setEditing(false)
    // Lets Back and Forward show the new text on this page too.
    if(single)router.refresh()
  }
  return <article>
    {onPin && post.pinned_at && <div className="pinned"><Glyph name="pin" fill/>Pinned</div>}
    <div className="row byline">
      {post.username && post.user_id?<><Link className="author" href={'/u/'+post.username}><Initial name={post.display_name||post.username} id={post.user_id} version={post.avatar_version}/>
        <span>{post.display_name}<small>@{post.username}</small></span></Link>
      <Follow person={{id:post.user_id,username:post.username,followed_by_me:post.followed_by_me}}/></>:
        <span className="author"><NoFace/><span>{nameless}{own && <small>only you know it’s yours</small>}</span></span>}
      <Menu label={'More options for '+storyBy(post.username)} items={[
        onPin && own && {label:post.pinned_at?'Unpin from profile':'Pin to profile',disabled:busy,onSelect:()=>change('pin')},
        editable && {label:'Edit',onSelect:()=>setEditing(true)},
        own && post.is_anonymous && {label:'Write a follow-up',onSelect:()=>location.assign('/write?from='+post.id+'&anonymous=1')},
        own && sharing.item,
        own && {label:'Delete',danger:true,onSelect:()=>setConfirm(true)},
        !own && {label:'Report story',onSelect:()=>user?setReporting(true):signIn({kind:'login'})},
        !own && user?.is_admin && {label:'Hide story',onSelect:()=>setDecision(hideStory(post.id,post.username))},
        !own && user?.is_admin && {label:'Delete story',danger:true,onSelect:()=>setDecision(deleteStory(post.id,post.username))}
      ]}/>
    </div>
    <AnswerTo related={post.related}/>
    {single?<SingleBody post={post}/>:<div className="body" dir="auto" lang={langOf(post.body)}><Link href={path}>{preview?full.slice(0,600).join('')+'…':post.body}{preview && <span className="more"> read more</span>}</Link></div>}
    <TagLinks tags={post.tags} kind={post.experience_type}/>
    {single && <p className="published">Published <time dateTime={post.created_at.slice(0,10)}>{new Date(post.created_at).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})}</time></p>}
    <div className="actions">
      <button onClick={like} disabled={busy} aria-pressed={liked}><Icon name="heart"/><span className="word">{liked?'liked':'like'}</span> <span>({count})</span></button>
      <button className="been" onClick={()=>user?been.toggle():signIn({kind:'been',id:post.id})} aria-pressed={own?undefined:been.been_by_me} disabled={own}
        title={own?'Readers who have been there':undefined}><Icon name="been"/>{own?'been there':'I’ve been there'} ({been.been_count})</button>
      <button className="commentButton" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><Icon name="comment"/><span className="word">comments</span> <span>({comments})</span></button>
      <button className={copied?"copied":undefined} onClick={copy} aria-label={copied?"copied":"copy link"}><Icon name="link"/><span>{copied?'copied!':'copy link'}</span></button>
      <button className="bookmark" aria-label={saved?'Remove from saved':'Save post'} title={saved?'Remove from saved':'Save post'}
        aria-pressed={saved} onClick={()=>change('bookmark')} disabled={busy}><Glyph name="saved" fill={saved}/><span>{saved?'Saved':'Save'}</span></button>
      <span className="score">{made[post.made]}{own && <span title="Only you can see this">{post.score===null?' · not enough to score yet':<>: <b>{post.score.toFixed(2)}</b> / 5 · only you</>}</span>}</span>
    </div>
    {own && sharing.line}
    {been.invite && <Invitation id={post.id} later={been.later}/>}
    {decision && <Decide decision={decision} close={()=>setDecision(null)} done={removed}/>}
    {reporting && <ReportDialog kind="post" id={post.id} close={()=>setReporting(false)}/>}
    {error && <p role="alert">{error}</p>}
    {open && <Comments post={post} single={single} count={comments} onCount={setComments}/>}
    {editing && user && <EditPost post={post} close={()=>setEditing(false)} saved={corrected}/>}
    {confirm && <Modal title="delete this post?" close={()=>setConfirm(false)}>
      <p>{post.username?'This will remove the post from the feed and @'+post.username+'\'s profile.':'This will remove the story from Scarr for everyone.'} You can’t undo this.</p>
      <div className="row"><button onClick={()=>setConfirm(false)}>cancel</button><button disabled={busy} className="primary" onClick={remove}>delete post</button></div>
    </Modal>}
  </article>
}

export function Timeline({initial,endpoint,filtered,topics=false}:{initial:Feed,endpoint:string,filtered:boolean,topics?:boolean}){
  const {explain,changes}=useSession()
  const following=initial.sort==='following'
  // Choosing Home or the current tab again delivers a new first page.
  const [shown,setShown]=useState(initial)
  const [start]=useState(()=>restored<Pick<Feed,'posts'|'next_cursor'>>(endpoint))
  const [posts,setPosts]=useState(()=>{
    if(!start)return initial.posts
    const back=latest(start.value.posts)
    return following?stillFollowed(back):back
  })
  const [cursor,setCursor]=useState(start?start.value.next_cursor:initial.next_cursor)
  useEffect(()=>{keep(endpoint,{posts,next_cursor:cursor})},[endpoint,posts,cursor])
  const opened=useRef(initial)
  useEffect(()=>{
    if(start && opened.current===initial)return
    arrived(initial.posts)
    if(following)followedAgain(initial.posts)
  },[initial,start])
  // Unfollowing someone takes their stories out of Following.
  useEffect(()=>{if(following)setPosts(old=>{const next=stillFollowed(old);return next.length===old.length?old:next})},[changes,following])
  useLayoutEffect(()=>{
    if(start)window.scrollTo(0,start.y)
    return keepScroll(endpoint,start?.y)
  },[endpoint,start])
  const [loading,setLoading]=useState(false)
  const [error,setError]=useState('')
  if(shown!==initial){setShown(initial);setPosts(initial.posts);setCursor(initial.next_cursor);setError('')}
  async function load(){
    setLoading(true);setError('')
    const asked=Date.now()
    try{
      const page=await api<Feed>(endpoint+'&cursor='+encodeURIComponent(cursor!))
      arrived(page.posts)
      if(following)followedAgain(page.posts,asked)
      const more=following?stillFollowed(page.posts):page.posts
      setPosts(prev=>[...prev,...more.filter(p=>!prev.some(old=>p.id===old.id))])
      setCursor(page.next_cursor)
    }catch(e){setError((e as Error).message)}
    finally{setLoading(false)}
  }
  // Everything loaded may be gone after an unfollow while older stories remain.
  useEffect(()=>{if(following && !posts.length && cursor && !loading && !error)void load()},[following,posts.length,cursor,loading,error])
  return <>
    {posts.map(post=><Story key={post.id} post={post}/>)}
    {error && <p role="alert">{error}</p>}
    <footer>{cursor?<button onClick={load} disabled={loading}>{loading?'loading…':'load more'}<Icon name="down"/></button>:
      posts.length?'you’ve reached the end':filtered?'No experiences of this type yet.':initial.sort==='following'?'Follow writers to see their posts here.':'nothing here yet'}
      <nav className="explore" aria-label="More on Scarr"><Link href="/stories">all stories</Link>{topics && <Link href="/topics">topics</Link>}
        {/* A real page for anyone who opens it in a new tab. Here the short version is quicker. */}
        <a className="aboutSmall" href="/how-it-works" onClick={e=>{if(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)return;e.preventDefault();explain()}}>how it works</a></nav></footer>
  </>
}
