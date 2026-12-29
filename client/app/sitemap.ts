import type {MetadataRoute} from 'next'
import {read} from './read'
import {policies} from './policy-list'
import {policyMode} from './policy-mode'
// Made for each request. The API is not running while the site is being built.
export const dynamic='force-dynamic'
export default async function sitemap():Promise<MetadataRoute.Sitemap>{
  const site=new URL(process.env.CLIENT_ORIGIN||'http://localhost:3000').origin
  const {posts,people}=await read<{posts:string[],people:string[]}>('/public-pages')
  return [{url:site},...(policyMode()==='approved'?policies.map(([path])=>({url:site+path})):[]),...posts.map(id=>({url:site+'/post/'+id})),...people.map(name=>({url:site+'/u/'+name}))]
}
