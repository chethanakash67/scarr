import Link from 'next/link'
import {notFound} from 'next/navigation'
import type {Metadata} from 'next'
import {Back} from './shell'
import {policies} from './policy-list'
import {policyMode} from './policy-mode'
import {about} from './site'

export type Policy={path:string,title:string,intro:string,sections:{id:string,title:string,body:React.ReactNode}[]}
export const policyMetadata=({path,title,intro}:Policy):Metadata=>policyMode()==='off'?{}:
  about({title:title+' | Scarr',description:intro,path,listed:policyMode()==='approved'})
/** A decision only the people who run Scarr can make. Replace each one before approving the pages. */
export function Decide({children}:{children:React.ReactNode}){
  return <span className="decide"><b>To decide:</b> {children}</span>
}
export function PolicyPage({path,title,intro,sections}:Policy){
  const mode=policyMode()
  if(mode==='off')notFound()
  return <article className="policy">
    <Back/>
    {mode==='draft' && <p className="draftNotice" role="note"><b>Draft for review.</b> This page describes how Scarr works today. It has not been approved by its founder or a lawyer, and visitors to the public site can’t see it.</p>}
    <nav className="policyTabs" aria-label="Policies">{policies.map(([href,name])=>
      <Link key={href} href={href} aria-current={href===path?'page':undefined}>{name}</Link>)}</nav>
    <h1>{title}</h1>
    <p className="policyIntro">{intro}</p>
    <details className="contents"><summary>On this page</summary><ol>{sections.map(s=><li key={s.id}><a href={'#'+s.id}>{s.title}</a></li>)}</ol></details>
    {sections.map(s=><section key={s.id} aria-labelledby={s.id}><h2 id={s.id}>{s.title}</h2>{s.body}</section>)}
  </article>
}
