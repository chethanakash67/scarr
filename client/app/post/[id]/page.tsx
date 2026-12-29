import type {Metadata} from 'next'
import {cache} from 'react'
import {read} from '../../read'
import {Story} from '../../timeline'
import {RelatedStories} from '../../connected'
import type {Post,Related} from '../../model'
import {Back} from '../../shell'
import {forViewer} from '../../for-viewer'
type Props={params:Promise<{id:string}>}
const load=cache((id:string)=>read<Post>('/posts/'+encodeURIComponent(id)))
/** Shortens at a word, never inside an emoji. */
function cut(text:string,max:number){
  const all=[...text]
  if(all.length<=max)return text
  const part=all.slice(0,max).join('')
  return part.replace(/\s+\S*$/u,'').replace(/[\s,;:–—-]+$/u,'')+'…'
}
// A shared link shows how the story begins instead of the site's own name.
export async function generateMetadata({params}:Props):Promise<Metadata>{
  const {id}=await params
  const post=await load(id)
  const text=post.body.replace(/\s+/gu,' ').trim()
  const opening=/^.+?[.!?।…]["'”’)]*(?=\s|$)/u.exec(text)?.[0]??text
  const title=cut(opening,70),author=post.username?post.display_name||'@'+post.username:'Anonymous'
  const description=cut(text,190),full=title+' · '+author+' on Scarr'
  return {title:full,description,alternates:{canonical:'/post/'+post.id},
    openGraph:{title,description,siteName:'Scarr',type:'article',url:'/post/'+post.id,authors:[author]},
    twitter:{card:'summary',title,description}}
}
export default function Page(props:Props){return forViewer(content(props))}
async function content({params}:Props){
  const {id}=await params
  const post=await load(id)
  return <><Back/><Story post={post} single/><RelatedStories key={id} id={id} initial={await read<Related>('/posts/'+encodeURIComponent(id)+'/related')}/></>
}
