'use client'
import Link from 'next/link'
import {policies} from './policy-list'
import {useSession} from './shell'

/** A quiet line of links. In dialogs they open a new tab, so nothing typed there is lost. */
export function PolicyLinks({newTab=false}:{newTab?:boolean}){
  const {policies:shown}=useSession()
  return shown?<nav className="policyLinks" aria-label="Policies">{policies.map(([href,name])=>
    <Link key={href} href={href} prefetch={false} target={newTab?'_blank':undefined}>{name}</Link>)}</nav>:null
}
