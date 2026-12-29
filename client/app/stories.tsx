'use client'
import Link from 'next/link'
import {useRef,useState} from 'react'
import {Initial} from './community'
import {NoFace,nameless} from './anonymous'
import {TagLinks} from './finder'
import {api} from './model'
import {Icon} from './shell'

type Hit={id:string,username:string|null,display_name:string|null,avatar_version:string|null,user_id:string|null,excerpt:string,tags:string[],experience_type:string|null}
export type Hits={stories:Hit[],next_cursor:string|null}
/** Marks what was searched for. The story is always shown as text, never as HTML. */
export function Marked({text,q}:{text:string,q:string}){
  const words=[q,...q.split(/\s+/u)].map(w=>w.replace(/^#(?=.)/u,'')).filter(Boolean).sort((a,b)=>b.length-a.length)
  if(!words.length)return text
  const parts=text.split(new RegExp('('+words.map(w=>w.replace(/[\\^$.*+?()[\]{}|\/]/g,'\\$&')).join('|')+')','giu'))
  return parts.map((part,i)=>i%2?<mark key={i}>{part}</mark>:part)
}
export function StoryResults({initial,q,query}:{initial:Hits,q:string,query:string}){
  const [stories,setStories]=useState(initial.stories)
  const [cursor,setCursor]=useState(initial.next_cursor)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const loading=useRef(false)
  async function load(){
    if(loading.current)return
    loading.current=true;setBusy(true);setError('')
    try{
      const page=await api<Hits>('/search?'+query+'&cursor='+encodeURIComponent(cursor!))
      setStories(old=>[...old,...page.stories.filter(s=>!old.some(x=>x.id===s.id))]);setCursor(page.next_cursor)
    }catch(e){setError((e as Error).message)}
    finally{loading.current=false;setBusy(false)}
  }
  if(!stories.length)return <div className="panel noPeople"><p><b>No stories found for “{q}”.</b></p>
    <p>Try fewer or simpler words, or look for a topic like “travel”. You can also search for people.</p></div>
  return <section className="panel storyResults" aria-label="stories found">
    {stories.map(s=><div className="storyHit" key={s.id}>
      {s.username && s.user_id?<Link className="who" href={'/u/'+s.username}><Initial name={s.display_name||s.username} id={s.user_id} version={s.avatar_version}/><b dir="auto">{s.display_name||'@'+s.username}</b></Link>:
        <span className="who"><NoFace/><b>{nameless}</b></span>}
      <Link className="opening" href={'/post/'+s.id} dir="auto"><Marked text={s.excerpt} q={q}/></Link>
      <TagLinks tags={s.tags} kind={s.experience_type}/>
    </div>)}
    {error && <p role="alert">{error}</p>}
    {cursor && <button disabled={busy} onClick={load}>{busy?'loading…':'load more'}<Icon name="down"/></button>}
  </section>
}
