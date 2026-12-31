import type {Metadata} from 'next'
import Link from 'next/link'
import {cache} from 'react'
import {aside,read} from '../../read'
import {Story} from '../../timeline'
import {RelatedLater,RelatedStories,TellYours} from '../../connected'
import {nameless} from '../../anonymous'
import {Counted} from '../../counted'
import {Facts,Trail} from '../../facts'
import {about,address} from '../../site'
import {summaryOf,titleOf} from '../../title'
import {topicPages} from '../../topic-pages'
import {topicLinks} from '../../topics-ready'
import type {Post,Related} from '../../model'
import {Back} from '../../shell'
import {forViewer} from '../../for-viewer'
type Props={params:Promise<{id:string}>}
const load=cache((id:string)=>read<Post>('/posts/'+encodeURIComponent(id)))
const nameOf=(post:Post)=>post.username?post.display_name||'@'+post.username:nameless
// A shared link shows how the story begins instead of the site's own name.
export async function generateMetadata({params}:Props):Promise<Metadata>{
  const post=await load((await params).id)
  const shared=titleOf(post.body),author=nameOf(post)
  return about({title:shared+' · '+author+' on Scarr',shared,description:summaryOf(post.body),path:'/post/'+post.id,listed:post.findable,kind:'article',author})
}
/** Only for a story with a name on it, and only what the page shows. Nothing is said about how it was
 * written, and an anonymous story gets none, so it can never point at a person. */
const storyFacts=(post:Post)=>({'@type':'SocialMediaPosting','@id':address('/post/'+post.id)+'#post',url:address('/post/'+post.id),mainEntityOfPage:address('/post/'+post.id),
  author:{'@type':'Person',name:nameOf(post),url:address('/u/'+post.username)},datePublished:post.created_at,text:post.body})
export default function Page(props:Props){return forViewer(content(props))}
async function content({params}:Props){
  const {id}=await params
  // Asked for together. The story doesn't wait long for the others. The browser asks for them again.
  const [post,related,topics]=await Promise.all([load(id),aside(read<Related>('/posts/'+encodeURIComponent(id)+'/related'),null),topicLinks()])
  const slug=topics.find(topic=>post.tags?.includes(topicPages[topic].tag))
  return <><Back/>
    <Trail steps={[['Home','/'],slug?[topicPages[slug].name,'/topics/'+slug]:['Stories','/stories'],[titleOf(post.body)]]}/>
    {post.findable && post.username && !post.is_anonymous && <Facts of={storyFacts(post)}/>}
    <Story post={post} single/>
    {related?<RelatedStories key={id} id={id} initial={related}/>:<RelatedLater key={id} id={id}/>}
    <p className="readOn">Been through something like this? <TellYours/>
      <Link href={slug?'/topics/'+slug:'/stories'}>{slug?'More '+topicPages[slug].name.toLowerCase()+' stories':'Browse more stories'}</Link></p>
    {post.findable && <Counted page="story" id={post.id}/>}
  </>
}
