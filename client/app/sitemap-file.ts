import {address} from './site'
import {mostBytes,mostEntries} from './sitemap-limits'
/** One sitemap file, or the list of them. No dates: Scarr doesn't store when a page last changed, and
 * a guess would teach search engines to ignore them. */
export function sitemapFile(paths:string[],index=false){
  const [list,one]=index?['sitemapindex','sitemap']:['urlset','url']
  const safe=(text:string)=>text.replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
  // Search engines ignore a file that is over their limits. Nobody would notice that pages are missing.
  if(paths.length>mostEntries)throw Error('A sitemap may not list more than '+mostEntries+' addresses, and this one has '+paths.length+'. The README says what to do.')
  const text='<?xml version="1.0" encoding="UTF-8"?>\n<'+list+' xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+
    paths.map(path=>'<'+one+'><loc>'+safe(address(path))+'</loc></'+one+'>\n').join('')+'</'+list+'>\n'
  if(Buffer.byteLength(text)>mostBytes)throw Error('A sitemap file is larger than search engines accept. The README says what to do.')
  return new Response(text,{headers:{'content-type':'application/xml; charset=utf-8','cache-control':'no-store'}})
}
/** An empty list would tell search engines that every page is gone. Asking again later is right. */
export const later=()=>new Response('Try again later.\n',{status:503,headers:{'retry-after':'120','cache-control':'no-store','content-type':'text/plain; charset=utf-8'}})
export type SitemapFiles={files:{posts:number[],people:number[]}}
export type PublicPages={posts:string[],people:string[]}
