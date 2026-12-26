'use client'
import Link from 'next/link'
import {useState} from 'react'
import {Follow,Initial} from './community'
import {api,type User} from './model'
import {Icon} from './shell'

export type People={people:(User & {headline:string,followed_by_me:boolean})[],next_cursor:string|null}
export function PeopleList({initial,q}:{initial:People,q:string}){
  const [people,setPeople]=useState(initial.people)
  const [cursor,setCursor]=useState(initial.next_cursor)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function load(){
    setBusy(true);setError('')
    try{
      const page=await api<People>('/people?q='+encodeURIComponent(q)+'&cursor='+encodeURIComponent(cursor!))
      setPeople(old=>[...old,...page.people.filter(p=>!old.some(x=>x.id===p.id))])
      setCursor(page.next_cursor)
    }catch(e){setError((e as Error).message)}
    finally{setBusy(false)}
  }
  if(!people.length)return <p className="panel noPeople">No one found for “{q}”. Try another name or username.</p>
  return <section className="panel people" aria-label="people found">
    {people.map(p=><div className="foundPerson" key={p.id}>
      <Link href={'/u/'+p.username}><Initial name={p.display_name||p.username} id={p.id} version={p.avatar_version}/>
        <span><b dir="auto">{p.display_name||'@'+p.username}</b><small>@{p.username}</small>{p.headline && <span className="line" dir="auto">{p.headline}</span>}</span></Link>
      <Follow person={p}/>
    </div>)}
    {error && <p role="alert">{error}</p>}
    {cursor && <button disabled={busy} onClick={load}>{busy?'loading…':'load more'}<Icon name="down"/></button>}
  </section>
}
