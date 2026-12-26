'use client'
import Link from 'next/link'
import {useRouter} from 'next/navigation'
import {useEffect,useState,type FormEvent} from 'react'
import {feedLabels,type Sort} from './model'
import {Glyph} from './profile-art'
import {startFresh} from './restore'
import {useSession,Write} from './shell'
import {tagNames} from './tags'

const address=(sort:string,tag:string)=>'/?'+new URLSearchParams({sort,...(tag?{tag}:{})})
export function TagLinks({tags=[]}:{tags?:string[]}){
  const known=tags.filter(tag=>tagNames[tag])
  return known.length?<div className="tags">{known.map(tag=>
    <Link key={tag} className="tag" href={address('latest',tag)} title={'More '+tagNames[tag]+' experiences'}>{tagNames[tag]}</Link>)}</div>:null
}
export function FeedTools({sort,q,tag}:{sort?:Sort,q:string,tag:string}){
  const {user}=useSession()
  const router=useRouter()
  const [input,setInput]=useState(q)
  useEffect(()=>setInput(q),[q])
  function find(text:string){
    startFresh()
    router.push(text?'/?'+new URLSearchParams({q:text}):'/')
  }
  return <>
    <div className="toolbar row">
      <div className="tabs">{Object.entries(feedLabels).map(([value,label])=>
        (user || value!=='following') && <Link key={value} href={address(value,tag)} aria-current={value===sort?'page':undefined}>{label}</Link>
      )}</div>
      <Write/>
    </div>
    <form className="finder" role="search" onSubmit={(e:FormEvent)=>{e.preventDefault();find(input.trim())}}>
      <label><Glyph name="search"/><input type="search" maxLength={100} aria-label="Search people" placeholder="Search people"
        value={input} onChange={e=>{setInput(e.target.value);if(!e.target.value && q)find('')}}/></label>
      <button>Search</button>
    </form>
    {(q || tag) && <p className="found">{q?<>People matching “{q}”</>:tagNames[tag]+' experiences'}
      <button onClick={()=>{setInput('');find('')}}>Clear</button></p>}
  </>
}
