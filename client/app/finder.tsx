'use client'
import Link from 'next/link'
import {useRouter} from 'next/navigation'
import {useEffect,useState,type FormEvent} from 'react'
import {feedLabels,type Sort} from './model'
import {Glyph} from './profile-art'
import {startFresh} from './restore'
import {useSession,Write} from './shell'
import {tagGroups,tagNames} from './tags'

const address=(sort:string,q:string,tag:string)=>'/?'+new URLSearchParams({...(sort?{sort}:{}),...(q?{q}:{}),...(tag?{tag}:{})})
export function TagLink({tag}:{tag?:string|null}){
  return tag && tagNames[tag]?<Link className="tag" href={address('latest','',tag)} title={'More '+tagNames[tag]+' experiences'}>{tagNames[tag]}</Link>:null
}
export function TagPicker({value,onChange,empty,...rest}:{value:string,onChange:(tag:string)=>void,empty:string,disabled?:boolean,'aria-label'?:string}){
  return <select {...rest} value={value} onChange={e=>onChange(e.target.value)}>
    <option value="">{empty}</option>
    {Object.entries(tagGroups).map(([group,tags])=><optgroup key={group} label={group}>
      {Object.entries(tags).map(([key,name])=><option key={key} value={key}>{name}</option>)}</optgroup>)}
  </select>
}
export function FeedTools({sort,chosen,q,tag}:{sort:Sort,chosen:string,q:string,tag:string}){
  const {user}=useSession()
  const router=useRouter()
  const [input,setInput]=useState(q)
  const [picked,setPicked]=useState(tag)
  useEffect(()=>setInput(q),[q])
  useEffect(()=>setPicked(tag),[tag])
  function show(text:string,kind:string){
    startFresh()
    // From Home, look through every post and not only the people they follow.
    router.push(address(chosen||(text||kind?'latest':''),text,kind))
  }
  return <>
    <div className="toolbar row">
      <div className="tabs">{Object.entries(feedLabels).map(([value,label])=>
        (user || value!=='following') && <Link key={value} href={address(value,q,tag)} aria-current={value===sort?'page':undefined}>{label}</Link>
      )}</div>
      <Write/>
    </div>
    <form className="finder" role="search" onSubmit={(e:FormEvent)=>{e.preventDefault();show(input.trim(),picked)}}>
      <label><Glyph name="search"/><input type="search" maxLength={100} aria-label="Search experiences" placeholder="Search experiences"
        value={input} onChange={e=>{setInput(e.target.value);if(!e.target.value && q)show('',picked)}}/></label>
      <TagPicker aria-label="Type of experience" empty="All types" value={picked} onChange={kind=>{setPicked(kind);show(input.trim(),kind)}}/>
      <button>Search</button>
    </form>
    {(q || tag) && <p className="found">{tag?tagNames[tag]+' experiences':'Experiences'}{q && <> matching “{q}”</>}
      <button onClick={()=>{setInput('');setPicked('');show('','')}}>Clear</button></p>}
  </>
}
