import {Timeline} from './timeline'
import {FeedTools} from './finder'
import {PeopleList,type People} from './people'
import {StoryResults,type Hits} from './stories'
import {kindOf} from './kinds'
import {isTag} from './tags'
import {read} from './read'
import {forViewer} from './for-viewer'
import type {Feed} from './model'
type Props={searchParams:Promise<Record<string,string|string[]|undefined>>}
export default function Page(props:Props){return forViewer(content(props))}
async function content({searchParams}:Props){
  const params=await searchParams
  const one=(name:string)=>typeof params[name]==='string'?params[name]:''
  const value=one('sort')
  const sort=value && ['top','for-you','following','latest'].includes(value)?value:'home'
  // Trim to the API's limit without splitting an emoji.
  const q=one('q').replaceAll('\0','').trim().slice(0,100).replace(/[\uD800-\uDBFF]$/,'').trim()
  const tag=isTag(params.tag)?params.tag:''
  const type=kindOf(params.type)??''
  if(q && one('in')==='people')return <>
    <FeedTools q={q} tag="" found="people"/>
    <PeopleList key={q} q={q} initial={await read<People>('/people?q='+encodeURIComponent(q))}/>
  </>
  if(q){
    const query=String(new URLSearchParams({q,...(type?{type}:{})}))
    return <>
      <FeedTools q={q} tag="" type={type}/>
      <StoryResults key={query} q={q} query={query} initial={await read<Hits>('/search?'+query)}/>
    </>
  }
  const endpoint='/posts?sort='+sort+(tag?'&tag='+tag:'')+(type?'&type='+type:'')
  const initial=await read<Feed>(endpoint)
  return <>
    <FeedTools sort={initial.sort} q="" tag={tag} type={type}/>
    <Timeline key={endpoint} initial={initial} endpoint={endpoint} filtered={!!tag || !!type}/>
  </>
}
