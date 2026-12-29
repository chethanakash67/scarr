'use client'
import Link from 'next/link'
import {useEffect,useState} from 'react'
import {api,type Post} from '../model'
import {Icon} from '../shell'

/** The story this one answers. Only its ID is kept with the draft; its words are never copied into the text. */
export function Answering({id,remove,disabled,anonymous}:{anonymous:boolean,id:string,remove:()=>void,disabled:boolean}){
  const [post,setPost]=useState<Post|null>(null)
  const [gone,setGone]=useState(false)
  useEffect(()=>{
    let here=true
    setPost(null);setGone(false)
    api<Post>('/posts/'+id).then(p=>{if(here)setPost(p)}).catch(e=>{if(here && [400,404].includes(e.status))setGone(true)})
    return ()=>{here=false}
  },[id])
  const text=post && [...post.body.replace(/\s+/gu,' ')]
  return <aside className="answering" aria-label="Connected story">
    <div>{gone?<p>The story you were answering isn’t available any more. You can still publish yours on its own.</p>:<>
      <p>{post?.is_mine?'A follow-up.':'You’ve been there too.'} This will be connected to {post?<Link href={'/post/'+id} target="_blank">{post.username?'@'+post.username+'’s story':post.is_mine?'your anonymous story':'an anonymous story'}</Link>:'another story'}.</p>
      {text && <blockquote dir="auto">{text.slice(0,90).join('')}{text.length>90 && '…'}</blockquote>}
      <small>Once you publish, both stories link to each other and everyone can see it.</small>
      {post?.is_mine && post.is_anonymous && !anonymous && <p role="alert">This would put your name right beside your anonymous story, so people could guess it’s yours. Tick “Post anonymously” below, or remove the connection.</p>}</>}</div>
    <button type="button" disabled={disabled} aria-label="Remove the connected story" title="Remove the connection" onClick={remove}><Icon name="close"/></button>
  </aside>
}
