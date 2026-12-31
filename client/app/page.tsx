import type {Metadata} from 'next'
import {Counted} from './counted'
import {Facts,siteFacts} from './facts'
import {readQuery,type Params} from './feed-query'
import {kinds} from './kinds'
import {about} from './site'
import {tagNames} from './tags'
import {topicLinks} from './topics-ready'
import {Timeline} from './timeline'
import {FeedTools} from './finder'
import {PeopleList,type People} from './people'
import {StoryResults,type Hits} from './stories'
import {read} from './read'
import {forViewer} from './for-viewer'
import type {Feed} from './model'
type Props={searchParams:Promise<Params>}
const headline='Real stories in people’s own words'
export async function generateMetadata({searchParams}:Props):Promise<Metadata>{
  const {q,plain,tag,type}=readQuery(await searchParams)
  // What someone searched for is theirs. It is never repeated in the title or a share preview.
  if(q)return about({title:'Search stories and people | Scarr',description:'Find stories and people on Scarr.'})
  // Only names from Scarr's own list, so nothing typed into the address ends up here.
  if(tag || type)return about({title:(tag?tagNames[tag]+' experiences':kinds[type]+' stories')+' | Scarr',description:'A filtered view of the stories on Scarr.'})
  return about({title:headline+' | Scarr',description:'Read first-person accounts of things people really lived through, told in their own words. Share an experience of yours by typing or speaking.',...(plain?{path:'/'}:{})})
}
export default function Page(props:Props){return forViewer(content(props))}
async function content({searchParams}:Props){
  const {sort,q,people,tag,type,plain}=readQuery(await searchParams)
  if(q && people)return <>
    <h1 className="hush">Search stories and people</h1>
    <FeedTools q={q} tag="" found="people"/>
    <PeopleList key={q} q={q} initial={await read<People>('/people?q='+encodeURIComponent(q))}/>
  </>
  if(q){
    const query=String(new URLSearchParams({q,...(type?{type}:{})}))
    return <>
      <h1 className="hush">Search stories and people</h1>
      <FeedTools q={q} tag="" type={type}/>
      <StoryResults key={query} q={q} query={query} initial={await read<Hits>('/search?'+query)}/>
    </>
  }
  const endpoint='/posts?sort='+sort+(tag?'&tag='+tag:'')+(type?'&type='+type:'')
  const [initial,topics]=await Promise.all([read<Feed>(endpoint),topicLinks()])
  return <>
    {/* The search box comes second in every view. Anywhere else, React would build a new one and the cursor would be lost. */}
    <h1 className="hush">{headline}</h1>
    <FeedTools sort={initial.sort} q="" tag={tag} type={type}/>
    <Timeline key={endpoint} initial={initial} endpoint={endpoint} filtered={!!tag || !!type} topics={!!topics.length}/>
    {plain && <Facts of={siteFacts()}/>}
    <Counted page="home"/>
  </>
}
