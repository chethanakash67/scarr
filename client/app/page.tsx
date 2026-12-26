import {Timeline} from './timeline'
import {FeedTools} from './finder'
import {PeopleList,type People} from './people'
import {isTag} from './tags'
import {read} from './read'
import type {Feed} from './model'
export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
  const params=await searchParams
  const one=(name:string)=>typeof params[name]==='string'?params[name]:''
  const value=one('sort')
  const sort=value && ['top','for-you','following','latest'].includes(value)?value:'home'
  // Trim to the API's limit without splitting an emoji.
  const q=one('q').replaceAll('\0','').trim().slice(0,100).replace(/[\uD800-\uDBFF]$/,'').trim()
  const tag=isTag(params.tag)?params.tag:''
  if(q)return <>
    <FeedTools q={q} tag=""/>
    <PeopleList key={q} q={q} initial={await read<People>('/people?q='+encodeURIComponent(q))}/>
  </>
  const endpoint='/posts?sort='+sort+(tag?'&tag='+tag:'')
  const initial=await read<Feed>(endpoint)
  return <>
    <FeedTools sort={initial.sort} q="" tag={tag}/>
    <Timeline key={endpoint} initial={initial} endpoint={endpoint} filtered={!!tag}/>
  </>
}
