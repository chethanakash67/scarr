import type {Metadata} from 'next'
import Link from 'next/link'
import {cache} from 'react'
import {read} from '../../read'
import {WriterPage} from '../../writer-page'
import {Counted} from '../../counted'
import {Facts,Trail} from '../../facts'
import {about,address} from '../../site'
import type {Feed,Profile} from '../../model'
import {Back} from '../../shell'
import {forViewer} from '../../for-viewer'
type Props={params:Promise<{username:string}>}
const load=cache((username:string)=>read<Feed>('/users/'+encodeURIComponent(username)+'?sort=latest'))
const nameOf=(p:Profile)=>p.display_name||'@'+p.username
export async function generateMetadata({params}:Props):Promise<Metadata>{
  const p=(await load((await params).username)).user!
  // The stored spelling of the username, however the address was typed.
  return about({title:(p.display_name?p.display_name+' (@'+p.username+')':'@'+p.username)+' on Scarr',path:'/u/'+p.username,listed:p.findable,kind:'profile',ownPicture:true,
    description:p.headline||(p.findable?'Read the real experiences '+nameOf(p)+' has shared, in their own words.':nameOf(p)+' on Scarr.')})
}
const writerFacts=(p:Profile)=>({'@type':'ProfilePage',url:address('/u/'+p.username),mainEntity:{'@type':'Person','@id':address('/u/'+p.username)+'#person',
  name:nameOf(p),...(p.display_name?{alternateName:'@'+p.username}:{}),url:address('/u/'+p.username),...(p.headline?{description:p.headline}:{})}})
export default function Page(props:Props){return forViewer(content(props))}
async function content({params}:Props){
  const {username}=await params
  const initial=await load(username),p=initial.user!
  return <><Back/>
    <Trail steps={[['Home','/'],['Stories','/stories'],[nameOf(p)]]}/>
    {p.findable && <Facts of={writerFacts(p)}/>}
    <WriterPage key={username} initial={initial}/>
    <p className="readOn"><Link href="/stories">Browse stories by everyone</Link></p>
    {p.findable && !p.blocked_by_me && <Counted page="writer" id={p.username}/>}</>
}
