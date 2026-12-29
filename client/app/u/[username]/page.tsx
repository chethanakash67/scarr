import type {Metadata} from 'next'
import {cache} from 'react'
import {read} from '../../read'
import {WriterPage} from '../../writer-page'
import type {Feed} from '../../model'
import {Back} from '../../shell'
import {forViewer} from '../../for-viewer'
type Props={params:Promise<{username:string}>}
const load=cache((username:string)=>read<Feed>('/users/'+encodeURIComponent(username)+'?sort=latest'))
export async function generateMetadata({params}:Props):Promise<Metadata>{
  const {username}=await params
  const p=(await load(username)).user!
  const title=(p.display_name?p.display_name+' (@'+p.username+')':'@'+p.username)+' on Scarr'
  const description=p.headline||'Read the real experiences '+(p.display_name||'@'+p.username)+' has shared, in their own words.'
  return {title,description,
    openGraph:{title,description,siteName:'Scarr',type:'profile',url:'/u/'+p.username},
    twitter:{card:'summary_large_image',title,description}}
}
export default function Page(props:Props){return forViewer(content(props))}
async function content({params}:Props){
  const {username}=await params
  return <><Back/><WriterPage key={username} initial={await load(username)}/></>
}
