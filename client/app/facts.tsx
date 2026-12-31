import Link from 'next/link'
import {Fragment} from 'react'
import {address,site} from './site'

/** Facts about a page for search engines. Only hand over what the page itself shows. A "<" is written
 * differently, so words in a story can never end this script. */
export function Facts({of}:{of:object}){
  return <script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify({'@context':'https://schema.org',...of}).replace(/</g,'\\u003c')}}/>
}
export const siteFacts=()=>({'@type':'WebSite','@id':site()+'/#website',name:'Scarr',url:site()+'/'})

type Step=readonly [name:string,path?:string]
/** Where a page belongs. The same steps are shown and described. The last one may be this page itself. */
export function Trail({steps}:{steps:Step[]}){
  return <nav className="trail" aria-label="Breadcrumb"><ol>{steps.map(([name,path])=><Fragment key={name}>
      <li>{path?<Link href={path}>{name}</Link>:<span aria-current="page">{name}</span>}</li></Fragment>)}</ol>
    <Facts of={{'@type':'BreadcrumbList',itemListElement:steps.map(([name,path],i)=>({'@type':'ListItem',position:i+1,name,...(path?{item:address(path)}:{})}))}}/>
  </nav>
}
