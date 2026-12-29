'use client'
import Link from 'next/link'
import {useEffect,useLayoutEffect,useState} from 'react'
import {Initial} from '../community'
import {NoFace} from '../anonymous'
import {api,type Notice,type Notices} from '../model'
import {keep,keepScroll,restored} from '../restore'
import {Back,Icon,useSession} from '../shell'
import {Time} from '../timeline'

export function SignInFirst(){
  const {signIn}=useSession()
  return <><Back/><section className="panel notices"><h1>Notifications</h1>
    <p>Sign in to see who liked, commented on or followed your writing.</p>
    <button className="primary" onClick={()=>signIn({kind:'login'})}>sign in</button></section></>
}
function message(n:Notice){
  const others=n.total-1
  if(n.kind==='been')return n.total===1?'Someone has been there too':n.total+' people have been there too'
  if(n.kind==='related')return (n.username?'':'Someone, anonymously,')+' wrote about their own experience after reading yours'
  if(n.kind==='follow')return ' started following you'
  if(n.kind==='comment')return ' commented on your post'
  if(n.kind==='reply')return (n.username?'':'The author of an anonymous story')+' replied to your comment'
  return (others?' and '+others+(others===1?' other':' others'):'')+' liked your post'
}
const place='notifications'
export function NoticeList({initial}:{initial:Notices}){
  const {refreshNotices}=useSession()
  const [start]=useState(()=>restored<Pick<Notices,'items'|'next_cursor'>>(place))
  const [shown,setShown]=useState(initial)
  const [items,setItems]=useState(start?start.value.items:initial.items)
  const [cursor,setCursor]=useState(start?start.value.next_cursor:initial.next_cursor)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  // Choosing the bell again delivers a new first page.
  if(shown!==initial){setShown(initial);setItems(initial.items);setCursor(initial.next_cursor);setError('')}
  useEffect(()=>{keep(place,{items,next_cursor:cursor})},[items,cursor])
  useLayoutEffect(()=>{
    if(start)window.scrollTo(0,start.y)
    return keepScroll(place,start?.y)
  },[start])
  useEffect(()=>{
    // A list handed back by Back may be older than what arrived since.
    const [had,now]=[start?.value.items[0],initial.items[0]]
    if(start && shown===initial && (had?.key!==now?.key || had?.at!==now?.at))return
    refreshNotices(initial.as_of)
  },[initial])
  async function load(){
    setBusy(true);setError('')
    try{
      const page=await api<Notices>('/me/notifications?cursor='+encodeURIComponent(cursor!))
      setItems(old=>[...old,...page.items.filter(n=>!old.some(x=>x.key===n.key))])
      setCursor(page.next_cursor)
    }catch(e){setError((e as Error).message)}
    finally{setBusy(false)}
  }
  return <><Back/><section className="panel notices"><h1>Notifications</h1>
    {items.map(n=><Link key={n.key} className={'notice'+(n.unread?' unread':'')} href={n.kind==='follow'?'/u/'+n.username:'/post/'+n.post_id+(n.comment_id?'#comment-'+n.comment_id:'')}>
      {n.username?<Initial name={n.display_name||n.username} id={n.user_id!} version={n.avatar_version}/>:n.kind!=='been'?<NoFace/>:<span className="initial someone"><Icon name="been"/></span>}
      <span><span className="said">{n.username && <b dir="auto">{n.display_name||'@'+n.username}</b>}{message(n)}{n.unread && <em>new</em>}</span>
        {n.comment && <q dir="auto">{n.comment}</q>}
        {n.excerpt && <small dir="auto">{n.excerpt}</small>}
        <Time date={n.at}/></span></Link>)}
    {!items.length && <p>Nothing yet. Likes, comments, replies and new followers will show up here.</p>}
    {error && <p role="alert">{error}</p>}
    {cursor && <footer><button disabled={busy} onClick={load}>{busy?'loading…':'load more'}<Icon name="down"/></button></footer>}
    <p className="muted">Choose what you hear about in Settings, on your profile.</p>
  </section></>
}
