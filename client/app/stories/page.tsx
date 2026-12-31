import type {Metadata} from 'next'
import Link from 'next/link'
import {cache} from 'react'
import {pageOf,pagePath,Pager,StoryList,type Archive} from '../archive'
import {Counted} from '../counted'
import {Trail} from '../facts'
import type {Params} from '../feed-query'
import {forViewer} from '../for-viewer'
import {read} from '../read'
import {about} from '../site'
import {topicPages} from '../topic-pages'
import {topicLinks} from '../topics-ready'

type Props={searchParams:Promise<Params>}
const base='/stories'
const load=cache((page:number)=>read<Archive>('/stories?page='+page))
export async function generateMetadata({searchParams}:Props):Promise<Metadata>{
  const page=pageOf((await searchParams).page,base),{stories}=await load(page)
  return about({title:'All stories'+(page>1?', page '+page:'')+' | Scarr',
    description:(page>1?'Page '+page+' of every':'Every')+' public story on Scarr, newest first. Real experiences told by the people who lived them.',
    path:pagePath(base,page),listed:!!stories.length})
}
export default function Page(props:Props){return forViewer(content(props))}
async function content({searchParams}:Props){
  const page=pageOf((await searchParams).page,base)
  const [{stories,more},topics]=await Promise.all([load(page),topicLinks()])
  return <>
    <Trail steps={[['Home','/'],['Stories',page>1?base:undefined],...(page>1?[['Page '+page] as const]:[])]}/>
    <div className="lead"><h1>All stories</h1>
      {page===1 && <p>Everything published on Scarr, newest first. Open one to read it in full.</p>}
      {page===1 && !!topics.length && <p>Or read about {topics.map((slug,i)=><span key={slug}>{i>0 && ', '}<Link href={'/topics/'+slug}>{topicPages[slug].name.toLowerCase()}</Link></span>)}.</p>}</div>
    {stories.length?<StoryList stories={stories} label="stories"/>:<div className="panel noPeople"><p>No stories here yet.</p></div>}
    <Pager base={base} page={page} more={more} label="Story archive pages"/>
    <Counted page="stories"/>
  </>
}
