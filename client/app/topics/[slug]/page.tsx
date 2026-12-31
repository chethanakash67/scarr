import type {Metadata} from 'next'
import Link from 'next/link'
import {notFound} from 'next/navigation'
import {cache} from 'react'
import {pageOf,pagePath,Pager,StoryList,type Archive} from '../../archive'
import {TellYours} from '../../connected'
import {Counted} from '../../counted'
import {Trail} from '../../facts'
import type {Params} from '../../feed-query'
import {forViewer} from '../../for-viewer'
import {read} from '../../read'
import {about} from '../../site'
import {tagNames} from '../../tags'
import {topicPages} from '../../topic-pages'
import {readyTopics} from '../../topics-ready'

type Props={params:Promise<{slug:string}>,searchParams:Promise<Params>}
const ready=cache(readyTopics)
const load=cache(async(slug:string,page:number)=>{
  const topic=topicPages[slug]
  const found=await read<Archive>('/stories?tag='+topic.tag+'&page='+page+(topic.first.length?'&first='+topic.first.join(','):''))
  // A subject nobody has written about is not a page.
  if(!found.stories.length && !found.first.length)notFound()
  return found
})
async function open({params,searchParams}:Props){
  const {slug}=await params
  if(!Object.hasOwn(topicPages,slug))notFound()
  const base='/topics/'+slug,page=pageOf((await searchParams).page,base)
  return {...await load(slug,page),slug,base,page,topic:topicPages[slug]}
}
// Until it is approved and has enough stories, the page works but nothing links to it.
export async function generateMetadata(props:Props):Promise<Metadata>{
  const {slug,topic,base,page}=await open(props)
  return about({title:topic.title+(page>1?', page '+page:'')+' | Scarr',description:(page>1?'Page '+page+'. ':'')+topic.intro,path:pagePath(base,page),listed:(await ready()).includes(slug)})
}
export default function Page(props:Props){return forViewer(content(props))}
async function content(props:Props){
  const [{slug,topic,base,page,first,stories,more},topics]=await Promise.all([open(props),ready()])
  const near=topic.near.filter(other=>topics.includes(other))
  return <>
    <Trail steps={[['Home','/'],topics.includes(slug)?['Topics','/topics']:['Stories','/stories'],[topic.name,page>1?base:undefined],...(page>1?[['Page '+page] as const]:[])]}/>
    <div className="lead"><h1>{topic.title}</h1>
      {page===1?<p>{topic.intro}</p>:<p>Older stories.</p>}</div>
    {!!first.length && <StoryList stories={first} label="stories to start with"/>}
    {!!stories.length && <StoryList stories={stories} label="stories"/>}
    <Pager base={base} page={page} more={more} label={topic.name+' story pages'}/>
    {page===1 && <p className="readOn">Only want some of these? {topic.details.map((tag,i)=><span key={tag}>{i>0 && ', '}<Link href={'/?sort=latest&tag='+tag} rel="nofollow">{tagNames[tag].toLowerCase()}</Link></span>)}.</p>}
    <p className="readOn">{near.map(other=><Link key={other} href={'/topics/'+other}>{topicPages[other].title}</Link>)}<Link href="/stories">Browse all stories</Link></p>
    <p className="readOn">{topic.ask} <TellYours/></p>
    <Counted page="topic" id={slug}/>
  </>
}
