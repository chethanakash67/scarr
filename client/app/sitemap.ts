import type {MetadataRoute} from 'next'
import {read} from './read'
// Made for each request. The API is not running while the site is being built.
export const dynamic='force-dynamic'
export default async function sitemap():Promise<MetadataRoute.Sitemap>{
  const site=new URL(process.env.CLIENT_ORIGIN||'http://localhost:3000').origin
  const {posts,people}=await read<{posts:string[],people:string[]}>('/public-pages')
  return [{url:site},...posts.map(id=>({url:site+'/post/'+id})),...people.map(name=>({url:site+'/u/'+name}))]
}
