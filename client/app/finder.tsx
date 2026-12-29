'use client'
import Link from 'next/link'
import {useRouter} from 'next/navigation'
import {useEffect,useRef,useState,useTransition,type FormEvent} from 'react'
import {feedLabels,type Sort} from './model'
import {Glyph} from './profile-art'
import {startFresh} from './restore'
import {useSession,Write} from './shell'
import {tagNames} from './tags'
import {kindOf,kinds} from './kinds'

const address=(sort:string,tag:string,type='')=>'/?'+new URLSearchParams({sort,...(tag?{tag}:{}),...(type?{type}:{})})
export function TagLinks({tags=[],kind}:{tags?:string[],kind?:string|null}){
  const known=tags.filter(tag=>tagNames[tag])
  const type=kindOf(kind)
  return known.length || type?<div className="tags">
    {type && <Link className="kind" href={'/?'+new URLSearchParams({sort:'latest',type})} title={'More '+kinds[type].toLowerCase()+' stories'}>{kinds[type]}</Link>}
    {known.map(tag=>
    <Link key={tag} className="tag" href={address('latest',tag)} title={'More '+tagNames[tag]+' experiences'}>{tagNames[tag]}</Link>)}</div>:null
}
export type Found='stories'|'people'
const place=(q:string,found:Found,type:string)=>'/?'+new URLSearchParams({q,...(found==='people'?{in:found}:type?{type}:{})})
export function FeedTools({sort,q,tag,type='',found='stories'}:{sort?:Sort,q:string,tag:string,type?:string,found?:Found}){
  const {user}=useSession()
  const router=useRouter()
  const [input,setInput]=useState(q)
  const [pending,go]=useTransition()
  // What this box asked for last. An address that arrives later must not undo newer typing.
  const asked=useRef(q)
  useEffect(()=>{if(q!==asked.current){asked.current=q;setInput(q)}},[q])
  function find(text:string,replace=false,where=found,kind=type){
    asked.current=text
    startFresh()
    const to=text?place(text,where,q?kind:''):'/'
    go(()=>{replace?router.replace(to,{scroll:false}):router.push(to)})
  }
  // On the results page the list follows the typing, once it stops for a moment.
  useEffect(()=>{
    const text=input.trim()
    if(!q || !text || text===asked.current)return
    const timer=setTimeout(()=>find(text,true),350)
    return ()=>clearTimeout(timer)
  },[input,q])
  const kind=kindOf(type)
  return <>
    {!q && <div className="toolbar row">
      <div className="tabs">{Object.entries(feedLabels).map(([value,label])=>
        (user || value!=='following') && <Link key={value} href={address(value,tag,type)} aria-current={value===sort?'page':undefined}>{label}</Link>
      )}</div>
      <Write/>
    </div>}
    <form className="finder" role="search" onSubmit={(e:FormEvent)=>{e.preventDefault();const text=input.trim();if(text)find(text)}}>
      <label><Glyph name="search"/><input type="search" enterKeyHint="search" maxLength={100} aria-label="Search stories and people" placeholder="Stories or people"
        value={input} onChange={e=>{setInput(e.target.value);if(!e.target.value && q)find('')}}/></label>
      <button>Search</button>
    </form>
    {q?<div className="searchTools">
      <div className="searchTabs" role="group" aria-label="What to search">
        {(['stories','people'] as const).map(value=><button key={value} aria-pressed={value===found} onClick={()=>find(asked.current,true,value,'')}>{value==='stories'?'Stories':'People'}</button>)}
      </div>
      {found==='stories' && <div className="kindFilter" role="group" aria-label="Kind of experience">
        {Object.entries(kinds).map(([key,name])=><button key={key} aria-pressed={key===type} onClick={()=>find(asked.current,true,'stories',key===type?'':key)}>{name}</button>)}
      </div>}
      <p className="found" role="status">{pending?'Searching…':<>{found==='people'?'People':'Stories'} matching “{q}”</>}<button onClick={()=>{setInput('');find('')}}>Clear</button></p>
    </div>:
    (tag || kind) && <p className="found">{tag?tagNames[tag]+' experiences':kinds[kind!]+' stories'}
      <button onClick={()=>{setInput('');find('')}}>Clear</button></p>}
  </>
}
