import Link from 'next/link'
import {notFound,permanentRedirect} from 'next/navigation'
import {nameless} from './anonymous'
import {TagLinks} from './finder'
import {langOf,summaryOf,titleOf} from './title'

type Listed={id:string,excerpt:string,tags:string[],experience_type:string|null,is_anonymous:boolean,username:string|null,display_name:string|null}
export type Archive={page:number,first:Listed[],stories:Listed[],more:boolean}
/** Reads ?page= strictly. The first page has one address, and a wrong number is a page that isn't there. */
export function pageOf(value:string|string[]|undefined,base:string){
  if(value===undefined)return 1
  if(value==='1')permanentRedirect(base)
  if(typeof value!=='string' || !/^[1-9]\d{0,5}$/.test(value))notFound()
  return Number(value)
}
export const pagePath=(base:string,page:number)=>page>1?base+'?page='+page:base
/** Openings of stories, with real links. Works without scripts. */
export function StoryList({stories,label}:{stories:Listed[],label:string}){
  return <section className="panel storyResults archive" aria-label={label}>{stories.map(s=><div className="storyHit" key={s.id}>
    <h2 lang={langOf(s.excerpt)} dir="auto"><Link className="opening" href={'/post/'+s.id} prefetch={false}>{titleOf(s.excerpt)}</Link></h2>
    <p dir="auto" lang={langOf(s.excerpt)}>{summaryOf(s.excerpt)}</p>
    <p className="by">by {s.username?<Link href={'/u/'+s.username} prefetch={false}><bdi>{s.display_name||'@'+s.username}</bdi></Link>:nameless}</p>
    <TagLinks tags={s.tags} kind={s.experience_type}/>
  </div>)}</section>
}
export function Pager({base,page,more,label}:{base:string,page:number,more:boolean,label:string}){
  return page>1 || more?<nav className="pager" aria-label={label}>
    {page>1?<Link href={pagePath(base,page-1)}>Newer stories</Link>:<span/>}
    <span aria-current="page">Page {page}</span>
    {more?<Link href={pagePath(base,page+1)}>Older stories</Link>:<span/>}
  </nav>:null
}
