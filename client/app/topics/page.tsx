import type {Metadata} from 'next'
import Link from 'next/link'
import {cache} from 'react'
import {Counted} from '../counted'
import {Trail} from '../facts'
import {forViewer} from '../for-viewer'
import {about} from '../site'
import {topicPages} from '../topic-pages'
import {readyTopics} from '../topics-ready'

// Made for each request. The API is not running while the site is being built.
export const dynamic='force-dynamic'
const load=cache(readyTopics)
export async function generateMetadata():Promise<Metadata>{
  return about({title:'Topics | Scarr',description:'Subjects with enough real stories on Scarr to spend some time in, each told by several people.',path:'/topics',listed:!!(await load()).length})
}
export default function Page(){return forViewer(content())}
async function content(){
  const topics=await load()
  return <>
    <Trail steps={[['Home','/'],['Topics']]}/>
    <div className="lead"><h1>Topics</h1><p>{topics.length?'Subjects that several people have written about.':'There is no topic with enough stories yet.'} <Link href="/stories">Browse all stories</Link></p></div>
    {!!topics.length && <section className="panel storyResults archive" aria-label="topics">{topics.map(slug=><div className="storyHit" key={slug}>
      <h2><Link className="opening" href={'/topics/'+slug}>{topicPages[slug].title}</Link></h2><p>{topicPages[slug].intro}</p></div>)}</section>}
    <Counted page="topic"/>
  </>
}
